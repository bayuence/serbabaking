<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, x-app, Authorization, apikey');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
  http_response_code(204);
  exit;
}

require_once __DIR__ . '/config.php';

$ALLOWED_TABLES = [
  'categories', 'units', 'suppliers', 'customers',
  'products', 'product_barcodes', 'product_units',
  'receipts', 'receipt_items', 'stock_batches',
  'sales', 'sale_items', 'stock_movements', 'audit_logs', 'settings'
];

$JSON_COLS = [
  'settings' => ['value'],
  'products' => ['supplier_links'],
];

$BOOL_COLS = [
  'products' => ['active', 'track_expiry'],
  'stock_movements' => ['resolved'],
];

function getPdo(): PDO {
  static $pdo = null;
  if ($pdo !== null) return $pdo;
  $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
  $pdo = new PDO($dsn, DB_USER, DB_PASS, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
  ]);
  return $pdo;
}

function respond($data, ?string $error = null, int $status = 200): void {
  http_response_code($status);
  echo json_encode(['data' => $data, 'error' => $error ? ['message' => $error] : null], JSON_UNESCAPED_UNICODE);
  exit;
}

function encodeVal(string $table, string $col, $val, array $JSON_COLS, array $BOOL_COLS) {
  if ($val === null) return null;
  if (in_array($col, $JSON_COLS[$table] ?? [], true)) {
    return is_string($val) ? $val : json_encode($val, JSON_UNESCAPED_UNICODE);
  }
  if (in_array($col, $BOOL_COLS[$table] ?? [], true)) {
    return $val ? 1 : 0;
  }
  if (is_bool($val)) return $val ? 1 : 0;
  if (is_array($val) || is_object($val)) return json_encode($val, JSON_UNESCAPED_UNICODE);
  return $val;
}

function decodeRow(string $table, array $row, array $JSON_COLS, array $BOOL_COLS): array {
  foreach ($JSON_COLS[$table] ?? [] as $jc) {
    if (array_key_exists($jc, $row) && is_string($row[$jc]) && $row[$jc] !== '') {
      $decoded = json_decode($row[$jc], true);
      if (json_last_error() === JSON_ERROR_NONE) {
        $row[$jc] = $decoded;
      }
    }
  }
  foreach ($BOOL_COLS[$table] ?? [] as $bc) {
    if (array_key_exists($bc, $row) && $row[$bc] !== null) {
      $row[$bc] = ((int)$row[$bc]) === 1;
    }
  }
  foreach (['buy_price_last', 'sell_price', 'wholesale_price', 'min_stock', 'display_qty',
            'last_audit_lost_qty', 'qty_per_scan', 'factor_to_base', 'buy_price', 'total_cost',
            'qty', 'qty_base', 'qty_remaining_base', 'subtotal', 'discount', 'total',
            'paid_amount', 'change_amount', 'cogs_total'] as $nc) {
    if (array_key_exists($nc, $row) && $row[$nc] !== null) {
      $row[$nc] = (float)$row[$nc];
    }
  }
  return $row;
}

try {
  $pdo = getPdo();
  $raw = file_get_contents('php://input');
  $body = $raw ? json_decode($raw, true) : [];
  if (!is_array($body)) $body = [];

  $action = $_GET['action'] ?? ($body['action'] ?? 'select');

  if ($action === 'init') {
    $sql = file_get_contents(__DIR__ . '/schema.sql');
    $pdo->exec($sql);
    respond(['ok' => true, 'message' => 'Schema initialized']);
  }

  if ($action === 'health') {
    $pdo->query('SELECT 1');
    respond(['ok' => true]);
  }

  if ($action === 'presensi_query') {
    $sql = (string)($body['sql'] ?? '');
    $params = is_array($body['params'] ?? null) ? $body['params'] : [];
    $ch = curl_init('https://kantor.donattour.com/api/presensi-bridge/query');
    curl_setopt_array($ch, [
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_POST => true,
      CURLOPT_HTTPHEADER => [
        'Authorization: Bearer donattour-bridge-2026-rahasia',
        'Content-Type: application/json',
        'Accept: application/json',
      ],
      CURLOPT_POSTFIELDS => json_encode(['sql' => $sql, 'params' => $params, 'mode' => 'select']),
      CURLOPT_TIMEOUT => 15,
    ]);
    $resp = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);
    if ($resp === false || $httpCode >= 400) {
      respond(null, $curlErr ?: "Bridge HTTP $httpCode", 502);
    }
    $decoded = json_decode($resp, true);
    if (!is_array($decoded) || empty($decoded['ok'])) {
      respond(null, $decoded['error'] ?? $decoded['message'] ?? 'Bridge error', 502);
    }
    respond($decoded['rows'] ?? []);
  }

  if ($action === 'rpc') {
    $fn = $body['fn'] ?? '';
    $params = $body['params'] ?? [];
    if ($fn === 'deduct_stock_atomic') {
      $pid = (string)($params['p_product_id'] ?? '');
      $qty = (float)($params['p_qty_base'] ?? 0);
      if ($pid === '') respond(null, 'p_product_id required', 400);

      $pdo->beginTransaction();
      $stmt = $pdo->prepare(
        'SELECT id, qty_remaining_base FROM stock_batches
         WHERE product_id = ? AND qty_remaining_base > 0
         ORDER BY (expiry_date IS NULL), expiry_date ASC, id ASC
         FOR UPDATE'
      );
      $stmt->execute([$pid]);
      $batches = $stmt->fetchAll();

      $rem = $qty;
      $upd = $pdo->prepare('UPDATE stock_batches SET qty_remaining_base = qty_remaining_base - ? WHERE id = ?');
      foreach ($batches as $b) {
        if ($rem <= 0) break;
        $avail = (float)$b['qty_remaining_base'];
        $take = min($avail, $rem);
        $upd->execute([$take, $b['id']]);
        $rem -= $take;
      }

      $sumStmt = $pdo->prepare('SELECT COALESCE(SUM(qty_remaining_base), 0) AS total_after FROM stock_batches WHERE product_id = ?');
      $sumStmt->execute([$pid]);
      $totalAfter = (float)($sumStmt->fetch()['total_after'] ?? 0);
      $pdo->commit();
      respond($totalAfter);
    }
    respond(null, 'Unknown RPC: ' . $fn, 400);
  }

  $table = (string)($body['table'] ?? ($_GET['table'] ?? ''));
  if (!in_array($table, $ALLOWED_TABLES, true)) {
    respond(null, 'Invalid table: ' . $table, 400);
  }

  $filters = $body['filters'] ?? [];
  $whereParts = [];
  $whereVals = [];
  foreach ($filters as $f) {
    $col = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($f['col'] ?? ''));
    $op = (string)($f['op'] ?? 'eq');
    $val = $f['val'] ?? null;
    if ($col === '') continue;
    $qCol = '`' . $col . '`';
    if ($op === 'eq') {
      if ($val === null) {
        $whereParts[] = "$qCol IS NULL";
      } else {
        $whereParts[] = "$qCol = ?";
        $whereVals[] = is_bool($val) ? ($val ? 1 : 0) : $val;
      }
    } elseif ($op === 'in' && is_array($val)) {
      if (count($val) === 0) {
        $whereParts[] = '1 = 0';
      } else {
        $ph = implode(',', array_fill(0, count($val), '?'));
        $whereParts[] = "$qCol IN ($ph)";
        foreach ($val as $v) $whereVals[] = $v;
      }
    } elseif ($op === 'like') {
      $whereParts[] = "$qCol LIKE ?";
      $whereVals[] = str_replace('*', '%', (string)$val);
    } elseif ($op === 'gte') {
      $whereParts[] = "$qCol >= ?";
      $whereVals[] = $val;
    } elseif ($op === 'lte') {
      $whereParts[] = "$qCol <= ?";
      $whereVals[] = $val;
    } elseif ($op === 'gt') {
      $whereParts[] = "$qCol > ?";
      $whereVals[] = $val;
    } elseif ($op === 'lt') {
      $whereParts[] = "$qCol < ?";
      $whereVals[] = $val;
    } elseif ($op === 'neq') {
      if ($val === null) {
        $whereParts[] = "$qCol IS NOT NULL";
      } else {
        $whereParts[] = "$qCol != ?";
        $whereVals[] = is_bool($val) ? ($val ? 1 : 0) : $val;
      }
    }
  }
  $whereSql = count($whereParts) > 0 ? ' WHERE ' . implode(' AND ', $whereParts) : '';

  if ($action === 'select') {
    $colsRaw = (string)($body['columns'] ?? '*');
    $colsSql = '*';
    if ($colsRaw !== '*' && trim($colsRaw) !== '') {
      $colList = array_filter(array_map(function ($c) {
        $clean = preg_replace('/[^a-zA-Z0-9_]/', '', trim($c));
        return $clean ? '`' . $clean . '`' : '';
      }, explode(',', $colsRaw)));
      if (count($colList) > 0) $colsSql = implode(', ', $colList);
    }
    $orderSql = '';
    if (!empty($body['order']) && is_array($body['order'])) {
      $oCol = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($body['order']['col'] ?? ''));
      $oDir = !empty($body['order']['asc']) ? 'ASC' : 'DESC';
      if ($oCol !== '') $orderSql = " ORDER BY `$oCol` $oDir";
    }
    $limitSql = '';
    if (!empty($body['limit']) && is_numeric($body['limit'])) {
      $limitSql = ' LIMIT ' . max(1, (int)$body['limit']);
    }

    $stmt = $pdo->prepare("SELECT $colsSql FROM `$table`$whereSql$orderSql$limitSql");
    $stmt->execute($whereVals);
    $rows = $stmt->fetchAll();
    $decoded = array_map(fn($r) => decodeRow($table, $r, $JSON_COLS, $BOOL_COLS), $rows);

    if (!empty($body['single'])) {
      respond($decoded[0] ?? null);
    }
    respond($decoded);
  }

  if ($action === 'insert' || $action === 'upsert') {
    $rows = $body['rows'] ?? [];
    if (isset($rows['id']) || isset($rows['key']) || (!isset($rows[0]) && count($rows) > 0)) {
      $rows = [$rows];
    }
    if (!is_array($rows) || count($rows) === 0) respond([]);

    $ignoreDup = !empty($body['ignoreDuplicates']);

    // Discover valid columns from schema
    $colStmt = $pdo->query("SHOW COLUMNS FROM `$table`");
    $validCols = array_column($colStmt->fetchAll(), 'Field');

    $pdo->beginTransaction();
    foreach ($rows as $row) {
      if (!is_array($row)) continue;
      $cols = [];
      $vals = [];
      foreach ($row as $k => $v) {
        if (!in_array($k, $validCols, true)) continue;
        $cols[] = '`' . $k . '`';
        $vals[] = encodeVal($table, $k, $v, $JSON_COLS, $BOOL_COLS);
      }
      if (count($cols) === 0) continue;
      $ph = implode(',', array_fill(0, count($cols), '?'));
      $colSql = implode(',', $cols);

      if ($action === 'insert') {
        $kw = $ignoreDup ? 'INSERT IGNORE INTO' : 'INSERT INTO';
        $stmt = $pdo->prepare("$kw `$table` ($colSql) VALUES ($ph)");
        $stmt->execute($vals);
      } else {
        if ($ignoreDup) {
          $stmt = $pdo->prepare("INSERT IGNORE INTO `$table` ($colSql) VALUES ($ph)");
          $stmt->execute($vals);
        } else {
          $updates = implode(',', array_map(fn($c) => "$c = VALUES($c)", $cols));
          $stmt = $pdo->prepare("INSERT INTO `$table` ($colSql) VALUES ($ph) ON DUPLICATE KEY UPDATE $updates");
          $stmt->execute($vals);
        }
      }
    }
    $pdo->commit();
    respond($rows);
  }

  if ($action === 'update') {
    $values = $body['values'] ?? [];
    if (!is_array($values) || count($values) === 0) respond(null, 'No values to update', 400);
    $colStmt = $pdo->query("SHOW COLUMNS FROM `$table`");
    $validCols = array_column($colStmt->fetchAll(), 'Field');

    $setParts = [];
    $setVals = [];
    foreach ($values as $k => $v) {
      if (!in_array($k, $validCols, true)) continue;
      $setParts[] = "`$k` = ?";
      $setVals[] = encodeVal($table, $k, $v, $JSON_COLS, $BOOL_COLS);
    }
    if (count($setParts) === 0) respond([]);
    $stmt = $pdo->prepare("UPDATE `$table` SET " . implode(', ', $setParts) . $whereSql);
    $stmt->execute(array_merge($setVals, $whereVals));
    respond(['updated' => $stmt->rowCount()]);
  }

  if ($action === 'delete') {
    $stmt = $pdo->prepare("DELETE FROM `$table`$whereSql");
    $stmt->execute($whereVals);
    respond(['deleted' => $stmt->rowCount()]);
  }

  respond(null, 'Unknown action: ' . $action, 400);
} catch (Throwable $e) {
  if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
    $pdo->rollBack();
  }
  respond(null, $e->getMessage(), 500);
}
