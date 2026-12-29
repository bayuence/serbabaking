const API_URL = 'https://serbabaking.donattour.com/api/index.php';
const SHEET_MASTER = 'Master Barang';
const SHEET_MUTASI = 'Log Mutasi';
const SHEET_STOK = 'Stok Gudang & Display';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Serba Baking')
    .addItem('1. Setup / Rapikan Semua Sheet', 'setupAllSheets')
    .addItem('2. Tarik Data Terbaru dari Aplikasi', 'syncFromSupabase')
    .addToUi();
}

// Dipanggil otomatis (realtime) oleh aplikasi setiap kali ada perubahan data
function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: true, busy: true }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  try {
    syncFromSupabase();
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function setupAllSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sMaster = getOrCreateSheet(ss, SHEET_MASTER);
  const sMutasi = getOrCreateSheet(ss, SHEET_MUTASI);
  const sStok = getOrCreateSheet(ss, SHEET_STOK);

  setupMasterSheet(sMaster);
  setupMutasiSheet(sMutasi);
  setupStokSheet(sStok);
  syncFromSupabase();
}

function getOrCreateSheet(ss, name) {
  let s = ss.getSheetByName(name);
  if (!s) s = ss.insertSheet(name);
  return s;
}

function styleBannerAndKpi(sheet, title, totalCols) {
  sheet.getRange(1, 1, 1, totalCols).merge()
    .setValue(title)
    .setFontFamily('Calibri').setFontSize(12).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setBackground('#ffffff').setFontColor('#0f172a');
  sheet.setRowHeight(1, 30);
  sheet.setRowHeight(2, 10);
  sheet.setRowHeight(3, 24);
  sheet.setRowHeight(4, 10);
  sheet.setRowHeight(5, 22);
  sheet.setRowHeight(6, 26);
  sheet.setFrozenRows(6);
}

function setupMasterSheet(sheet) {
  sheet.clear();
  styleBannerAndKpi(sheet, 'MASTER BARANG — KATALOG, SUPPLIER, BARCODE & HARGA JUAL', 16);

  // KPI Baris 3
  sheet.getRange('A3').setValue('Total Jenis Barang (SKU)').setFontSize(9).setFontColor('#475569');
  sheet.getRange('B3').setFormula('=COUNTA(A7:A500)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('C3').setValue('Rata-Rata Harga Beli').setFontSize(9).setFontColor('#475569');
  sheet.getRange('D3').setFormula('=IFERROR(AVERAGE(J7:J500);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');
  sheet.getRange('F3').setValue('Rata-Rata Margin Satuan').setFontSize(9).setFontColor('#475569');
  sheet.getRange('G3').setFormula('=IFERROR(AVERAGE(L7:L500);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('0.0%');
  sheet.getRange('I3').setValue('Rata-Rata Jual Satuan').setFontSize(9).setFontColor('#475569');
  sheet.getRange('J3').setFormula('=IFERROR(AVERAGE(M7:M500);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');
  sheet.getRange('L3').setValue('Rata-Rata Jual Kemasan').setFontSize(9).setFontColor('#475569');
  sheet.getRange('O3').setFormula('=IFERROR(AVERAGE(O7:O500);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');

  // Group Headers Baris 5
  const groups = [
    [1, 5, 'IDENTITAS PRODUK & SUPPLIER'],
    [6, 4, 'ISI, TIPE & BARCODE (FORMAT TEKS)'],
    [10, 7, 'HARGA BELI, MARGIN & HARGA JUAL (SATUAN & KEMASAN)']
  ];
  groups.forEach(([col, span, text]) => {
    sheet.getRange(5, col, 1, span).merge().setValue(text)
      .setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
  });

  // Column Headers Baris 6 (16 kolom: semua kolom lama tetap ada + kolom Tipe)
  const headers = [
    'Kode Barang', 'Nama Barang', 'Merek', 'Nama Supplier', 'No HP Supplier',
    'Isi', 'Tipe', 'Barcode Eceran', 'Barcode Besar',
    'Harga Beli Kemasan', 'Modal Satuan', 'Margin Satuan (%)',
    'Harga Jual Satuan', 'Margin Kemasan (%)', 'Harga Jual Kemasan', 'Jatuhnya / Satuan'
  ];
  sheet.getRange(6, 1, 1, 16).setValues([headers])
    .setBackground('#334155').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');

  sheet.getRange('E7:E500').setNumberFormat('@');
  sheet.getRange('F7:F500').setNumberFormat('#,##0.##').setHorizontalAlignment('right');
  sheet.getRange('G7:G500').setHorizontalAlignment('left');
  sheet.getRange('H7:I500').setNumberFormat('@');
  sheet.getRange('J7:K500').setNumberFormat('"Rp"#,##0');
  sheet.getRange('L7:L500').setNumberFormat('0.0%');
  sheet.getRange('M7:M500').setNumberFormat('"Rp"#,##0');
  sheet.getRange('N7:N500').setNumberFormat('0.0%');
  sheet.getRange('O7:P500').setNumberFormat('"Rp"#,##0');

  const widths = [110, 220, 100, 140, 120, 65, 75, 135, 135, 130, 115, 95, 125, 95, 130, 125];
  widths.forEach((w, idx) => sheet.setColumnWidth(idx + 1, w));
}

function setupMutasiSheet(sheet) {
  styleBannerAndKpi(sheet, 'LOG MUTASI BARANG — SCAN BARCODE MASUK & KELUAR', 9);

  // KPI Baris 3
  sheet.getRange('A3').setValue('Total Transaksi').setFontSize(9).setFontColor('#475569');
  sheet.getRange('B3').setFormula('=COUNTA(A7:A1000)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('D3').setValue('Total Barang Masuk').setFontSize(9).setFontColor('#475569');
  sheet.getRange('E3').setFormula('=SUMIF(B7:B1000;"Masuk";H7:H1000)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('G3').setValue('Total Barang Keluar').setFontSize(9).setFontColor('#475569');
  sheet.getRange('H3').setFormula('=SUMIF(B7:B1000;"Keluar";H7:H1000)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');

  // Group Headers Baris 5
  const groups = [
    [1, 3, 'INPUT TRANSAKSI & SCAN BARCODE'],
    [4, 3, 'IDENTIFIKASI PRODUK OTOMATIS'],
    [7, 3, 'KUANTITAS, KONVERSI PCS & CATATAN']
  ];
  groups.forEach(([col, span, text]) => {
    sheet.getRange(5, col, 1, span).merge().setValue(text)
      .setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
  });

  // Column Headers Baris 6
  const headers = [
    'Tanggal', 'Jenis Transaksi', 'Scan Barcode',
    'Kode Barang (Auto)', 'Nama Barang (Auto)', 'Satuan (Auto)',
    'Qty', 'Total Konversi Pcs (Auto)', 'Keterangan'
  ];
  sheet.getRange(6, 1, 1, 9).setValues([headers])
    .setBackground('#334155').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');

  sheet.getRange('A7:A1000').setNumberFormat('yyyy-mm-dd').setHorizontalAlignment('center');
  sheet.getRange('B7:B1000').setHorizontalAlignment('center');
  sheet.getRange('C7:C1000').setNumberFormat('@');
  sheet.getRange('G7:H1000').setNumberFormat('#,##0');

  // Dropdown Masuk / Keluar
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(['Masuk', 'Keluar'], true).setAllowInvalid(false).build();
  sheet.getRange('B7:B1000').setDataValidation(rule);

  // Conditional Formatting Masuk (Hijau) & Keluar (Kuning)
  const rules = [
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Masuk').setBackground('#dcfce7').setFontColor('#166534').setRanges([sheet.getRange('B7:B1000')]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Keluar').setBackground('#fef9c3').setFontColor('#854d0e').setRanges([sheet.getRange('B7:B1000')]).build()
  ];
  sheet.setConditionalFormatRules(rules);

  // Rumus Baris 7..500
  const fDEF = [], fH = [];
  for (let r = 7; r <= 500; r++) {
    fDEF.push([
      `=IF(C${r}="";"";IFERROR(INDEX('${SHEET_MASTER}'!$A$7:$A$200;MATCH(C${r};'${SHEET_MASTER}'!$G$7:$G$200;0));INDEX('${SHEET_MASTER}'!$A$7:$A$200;MATCH(C${r};'${SHEET_MASTER}'!$H$7:$H$200;0))))`,
      `=IF(D${r}="";"";INDEX('${SHEET_MASTER}'!$B$7:$B$200;MATCH(D${r};'${SHEET_MASTER}'!$A$7:$A$200;0)))`,
      `=IF(C${r}="";"";IF(COUNTIF('${SHEET_MASTER}'!$G$7:$G$200;C${r})>0;"Pcs";"Dus"))`
    ]);
    fH.push([
      `=IF(G${r}="";"";IF(F${r}="Dus";G${r}*INDEX('${SHEET_MASTER}'!$F$7:$F$200;MATCH(D${r};'${SHEET_MASTER}'!$A$7:$A$200;0));G${r}))`
    ]);
  }
  sheet.getRange(7, 4, fDEF.length, 3).setFormulas(fDEF);
  sheet.getRange(7, 8, fH.length, 1).setFormulas(fH);

  const widths = [105, 110, 140, 115, 220, 95, 70, 150, 230];
  widths.forEach((w, idx) => sheet.setColumnWidth(idx + 1, w));
}

function setupStokSheet(sheet) {
  styleBannerAndKpi(sheet, 'STOK GUDANG (DUS UTUH) & DISPLAY RAK (ECERAN PCS) — REAL-TIME', 10);

  // KPI Baris 3
  sheet.getRange('A3').setValue('Total Masuk (Pcs)').setFontSize(9).setFontColor('#475569');
  sheet.getRange('B3').setFormula('=SUM(E7:E200)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('C3').setValue('Total Keluar (Pcs)').setFontSize(9).setFontColor('#475569');
  sheet.getRange('D3').setFormula('=SUM(F7:F200)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('E3').setValue('Total Dus Gudang').setFontSize(9).setFontColor('#475569');
  sheet.getRange('F3').setFormula('=SUM(G7:G200)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('G3').setValue('Total Display (Pcs)').setFontSize(9).setFontColor('#475569');
  sheet.getRange('H3').setFormula('=SUM(H7:H200)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('I3').setValue('Nilai Aset Modal').setFontSize(9).setFontColor('#475569');
  sheet.getRange('J3').setFormula('=SUM(J7:J200)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');

  // Group Headers Baris 5
  const groups = [
    [1, 4, 'DATA PRODUK (OTOMATIS DARI MASTER BARANG)'],
    [5, 2, 'AKUMULASI MUTASI'],
    [7, 4, 'SALDO STOK REAL-TIME, STATUS & NILAI ASET']
  ];
  groups.forEach(([col, span, text]) => {
    sheet.getRange(5, col, 1, span).merge().setValue(text)
      .setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
  });

  // Column Headers Baris 6
  const headers = [
    'Kode Barang', 'Nama Barang', 'Merek', 'Isi / Dus',
    'Total Masuk (Pcs) (Auto)', 'Total Keluar (Pcs) (Auto)',
    'Stok Dus Gudang (Auto)', 'Display / Rak Pcs (Auto)', 'Status Stok (Auto)', 'Nilai Aset Modal (Auto)'
  ];
  sheet.getRange(6, 1, 1, 10).setValues([headers])
    .setBackground('#334155').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');

  sheet.getRange('D7:H200').setNumberFormat('#,##0');
  sheet.getRange('I7:I200').setHorizontalAlignment('center').setFontWeight('bold');
  sheet.getRange('J7:J200').setNumberFormat('"Rp"#,##0');

  const rules = [
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('AMAN').setBackground('#dcfce7').setFontColor('#166534').setRanges([sheet.getRange('I7:I200')]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('HABIS').setBackground('#fee2e2').setFontColor('#991b1b').setRanges([sheet.getRange('I7:I200')]).build()
  ];
  sheet.setConditionalFormatRules(rules);

  const rows = [];
  for (let r = 7; r <= 200; r++) {
    rows.push([
      `=IF('${SHEET_MASTER}'!A${r}="";"";'${SHEET_MASTER}'!A${r})`,
      `=IF(A${r}="";"";'${SHEET_MASTER}'!B${r})`,
      `=IF(A${r}="";"";'${SHEET_MASTER}'!C${r})`,
      `=IF(A${r}="";"";'${SHEET_MASTER}'!F${r})`,
      `=IF(A${r}="";"";SUMIFS('${SHEET_MUTASI}'!$H$7:$H$1000;'${SHEET_MUTASI}'!$D$7:$D$1000;A${r};'${SHEET_MUTASI}'!$B$7:$B$1000;"Masuk"))`,
      `=IF(A${r}="";"";SUMIFS('${SHEET_MUTASI}'!$H$7:$H$1000;'${SHEET_MUTASI}'!$D$7:$D$1000;A${r};'${SHEET_MUTASI}'!$B$7:$B$1000;"Keluar"))`,
      `=IF(A${r}="";"";QUOTIENT(E${r}-F${r};D${r}))`,
      `=IF(A${r}="";"";MOD(E${r}-F${r};D${r}))`,
      `=IF(A${r}="";"";IF((E${r}-F${r})<=0;"HABIS";"AMAN"))`,
      `=IF(A${r}="";"";(E${r}-F${r})*'${SHEET_MASTER}'!J${r})`
    ]);
  }
  sheet.getRange(7, 1, rows.length, 10).setFormulas(rows);

  const widths = [110, 220, 110, 80, 145, 145, 140, 140, 115, 145];
  widths.forEach((w, idx) => sheet.setColumnWidth(idx + 1, w));
}

function fetchSupabase(table, query) {
  const filters = [];
  let order = null;
  if (query && query !== 'select=*') {
    query.split('&').forEach((part) => {
      const [k, v] = part.split('=');
      if (!k || !v) return;
      if (k === 'order') {
        const [col, dir] = v.split('.');
        order = { col: col, asc: dir !== 'desc' };
      } else if (v.startsWith('eq.')) {
        const raw = v.slice(3);
        filters.push({ col: k, op: 'eq', val: raw === 'true' ? true : (raw === 'false' ? false : raw) });
      }
    });
  }
  const res = UrlFetchApp.fetch(API_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      action: 'select',
      table: table,
      columns: '*',
      filters: filters,
      order: order
    })
  });
  const parsed = JSON.parse(res.getContentText());
  return parsed.data || [];
}

function syncFromSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(SHEET_MASTER) || !ss.getSheetByName(SHEET_MUTASI) || !ss.getSheetByName(SHEET_STOK)) {
    setupAllSheets();
  }
  const sMaster = ss.getSheetByName(SHEET_MASTER);
  const sMutasi = ss.getSheetByName(SHEET_MUTASI);
  const sStok = ss.getSheetByName(SHEET_STOK);

  const products = fetchSupabase('products', 'active=eq.true&order=name.asc');
  const barcodes = fetchSupabase('product_barcodes', 'select=*');
  const pUnits = fetchSupabase('product_units', 'select=*');
  const units = fetchSupabase('units', 'select=*');
  const movements = fetchSupabase('stock_movements', 'order=created_at.asc');

  const unitNameById = {};
  units.forEach((u) => { unitNameById[u.id] = u.name; });

  const prodById = {};
  products.forEach((p) => { prodById[p.id] = p; });

  const bcByProd = {};
  barcodes.forEach((b) => {
    if (!bcByProd[b.product_id]) bcByProd[b.product_id] = [];
    bcByProd[b.product_id].push(b);
  });

  const bulkUnitByProd = {};
  pUnits.forEach((u) => {
    if (u.factor_to_base > 1) bulkUnitByProd[u.product_id] = u;
  });

  // Helper tampilkan Isi & Tipe yang manusiawi (kg/liter/dus/eceran)
  function describeUnit(p) {
    const baseName = (unitNameById[p.base_unit_id] || 'eceran').toLowerCase();
    const bulk = bulkUnitByProd[p.id];
    const factor = bulk ? Number(bulk.factor_to_base) : 1;
    const bulkName = bulk ? (unitNameById[bulk.unit_id] || 'dus').toLowerCase() : baseName;

    if (baseName === 'gram' || baseName === 'ml') {
      const displayUnit = baseName === 'ml' ? 'liter' : 'kg';
      const isi = factor >= 1000 ? factor / 1000 : 1;
      const modalSatuan = (p.buy_price_last || 0) * 1000;
      const jualSatuan = (p.sell_price || 0) * 1000;
      const beliKemasan = bulk && bulk.buy_price > 0 ? bulk.buy_price : (p.buy_price_last || 0) * factor;
      const jualKemasan = bulk && bulk.sell_price > 0 ? bulk.sell_price : jualSatuan * isi;
      return { isi, tipe: displayUnit, factor, modalSatuan, jualSatuan, beliKemasan, jualKemasan, baseName };
    }
    const beliKemasan = bulk && bulk.buy_price > 0 ? bulk.buy_price : (p.buy_price_last || 0) * factor;
    const jualKemasan = bulk && bulk.sell_price > 0 ? bulk.sell_price : (p.sell_price || 0) * factor;
    return {
      isi: factor,
      tipe: factor > 1 ? bulkName : baseName,
      factor,
      modalSatuan: p.buy_price_last || 0,
      jualSatuan: p.sell_price || 0,
      beliKemasan,
      jualKemasan,
      baseName,
    };
  }

  const masterRows = products.map((p) => {
    const info = describeUnit(p);
    const listBc = bcByProd[p.id] || [];
    const bcPcs = listBc.find((b) => b.unit_id === p.base_unit_id)?.barcode || '';
    const bcDus = listBc.find((b) => b.unit_id !== p.base_unit_id)?.barcode || '';
    const beliKemasan = Math.round(info.beliKemasan);
    const modalSatuan = Math.round(info.modalSatuan);
    const jualSatuan = Math.round(info.jualSatuan);
    const jualKemasan = Math.round(info.jualKemasan);
    const marginSatuan = modalSatuan > 0 ? Math.max(0, (jualSatuan - modalSatuan) / modalSatuan) : 0;
    const marginKemasan = beliKemasan > 0 ? Math.max(0, (jualKemasan - beliKemasan) / beliKemasan) : 0;
    const jatuhnyaSatuan = info.isi > 0 ? Math.round(jualKemasan / info.isi) : jualSatuan;
    return {
      row: [
        p.sku, p.name, p.brand || '', '', '',
        info.isi, info.tipe, bcPcs, bcDus,
        beliKemasan, modalSatuan, marginSatuan,
        jualSatuan, marginKemasan, jualKemasan, jatuhnyaSatuan
      ],
      primaryBc: bcPcs || bcDus || p.sku,
      info,
    };
  });

  sMaster.getRange('A7:P500').clearContent();
  if (masterRows.length > 0) {
    sMaster.getRange(7, 1, masterRows.length, 16).setValues(masterRows.map((m) => m.row));
  }

  const prodBcMap = {};
  const stockInMap = {};
  const stockOutMap = {};
  products.forEach((p, idx) => {
    prodBcMap[p.id] = masterRows[idx].primaryBc;
    stockInMap[p.id] = 0;
    stockOutMap[p.id] = 0;
  });

  // Tulis langsung seluruh kolom Log Mutasi (A..I)
  const mutRows = movements
    .filter((m) => m.qty_base !== 0 && prodById[m.product_id])
    .map((m) => {
      const p = prodById[m.product_id];
      const d = new Date(m.created_at);
      const jenis = m.qty_base > 0 ? 'Masuk' : 'Keluar';
      const baseUnitName = unitNameById[p.base_unit_id] || 'eceran';
      const qtyBaseAbs = Math.abs(m.qty_base);
      if (m.qty_base > 0) stockInMap[m.product_id] += qtyBaseAbs;
      else stockOutMap[m.product_id] += qtyBaseAbs;
      return [
        d,
        jenis,
        prodBcMap[m.product_id] || p.sku,
        p.sku,
        p.name,
        baseUnitName,
        qtyBaseAbs,
        qtyBaseAbs,
        m.reason || ''
      ];
    });

  sMutasi.getRange('A7:I1000').clearContent();
  if (mutRows.length > 0) {
    sMutasi.getRange(7, 1, mutRows.length, 9).setValues(mutRows);
  }

  // Tulis langsung Stok Gudang & Display agar akurat (tidak pernah dikali dua)
  const stokRows = products.map((p, idx) => {
    const info = masterRows[idx].info;
    const masuk = stockInMap[p.id] || 0;
    const keluar = stockOutMap[p.id] || 0;
    const saldo = Math.max(0, masuk - keluar);
    const kemasanUtuh = info.factor > 1 ? Math.floor(saldo / info.factor) : saldo;
    const sisaSatuan = info.factor > 1 ? saldo % info.factor : 0;
    const status = saldo > 0 ? 'AMAN' : 'HABIS';
    const nilaiAset = Math.round(saldo * (p.buy_price_last || 0));
    return [p.sku, p.name, info.isi, info.tipe, masuk, keluar, kemasanUtuh, sisaSatuan, status, nilaiAset];
  });

  sStok.getRange('A7:J500').clearContent();
  if (stokRows.length > 0) {
    sStok.getRange(7, 1, stokRows.length, 10).setValues(stokRows);
  }
}

function doGet() {
  syncFromSupabase();
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
