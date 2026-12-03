const SUPABASE_URL = 'https://zmiegiaxbriqqfwwnrmd.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_anJYibxHbxEXZU1dBbGkCw_w6MGrmCf';
const SHEET_NAME = 'Gudang';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Serba Baking')
    .addItem('1. Setup / Rapikan Sheet Gudang', 'setupGudangSheet')
    .addItem('2. Tarik Data Terbaru dari Aplikasi', 'syncFromSupabase')
    .addToUi();
}

function setupGudangSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  const headersLeft = [
    'Kode Barang', 'Nama Barang', 'Merek', 'Supplier', 'No HP Supplier',
    'Isi per Dus', 'Barcode Pcs', 'Barcode Dus', 'Harga Beli / Dus',
    'Modal / Pcs (Auto)', 'Margin Pcs (%)', 'Harga Jual Pcs (Auto)',
    'Margin Dus (%)', 'Harga Jual Dus (Auto)', 'Jatuhnya / Pcs (Auto)',
    'Sisa Dus Utuh (Auto)', 'Sisa Eceran Pcs (Auto)', 'Nilai Aset Stok (Auto)'
  ];
  const headersRight = [
    'Tanggal', 'Jenis Transaksi', 'Scan Barcode', 'Kode Barang (Auto)',
    'Nama Barang (Auto)', 'Satuan (Auto)', 'Qty', 'Total Konversi Pcs (Auto)'
  ];

  // Header Baris 1
  sheet.getRange(1, 1, 1, 18).setValues([headersLeft])
    .setBackground('#78350f').setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center');
  sheet.getRange(1, 20, 1, 8).setValues([headersRight])
    .setBackground('#1e3a8a').setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center');

  // Kolom S sebagai pembatas
  sheet.setColumnWidth(19, 18);
  sheet.getRange('S:S').setBackground('#e7e5e4');
  sheet.setFrozenRows(1);

  // Format Plain Text untuk No HP, Barcode Pcs, Barcode Dus, Scan Barcode
  sheet.getRange('E2:E1000').setNumberFormat('@');
  sheet.getRange('G2:H1000').setNumberFormat('@');
  sheet.getRange('V2:V1000').setNumberFormat('@');

  // Format Angka, Persen, Rupiah, Tanggal
  sheet.getRange('K2:K1000').setNumberFormat('0%');
  sheet.getRange('M2:M1000').setNumberFormat('0%');
  sheet.getRange('I2:J1000').setNumberFormat('#,##0');
  sheet.getRange('L2:L1000').setNumberFormat('#,##0');
  sheet.getRange('N2:O1000').setNumberFormat('#,##0');
  sheet.getRange('R2:R1000').setNumberFormat('#,##0');
  sheet.getRange('T2:T1000').setNumberFormat('dd/MM/yyyy');

  // Dropdown Jenis Transaksi (Kolom U)
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Masuk', 'Keluar'], true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange('U2:U1000').setDataValidation(rule);

  // Pasang rumus baris 2..200 (kiri) dan 2..500 (kanan)
  applyMasterFormulas(sheet, 2, 200);
  applyMutationFormulas(sheet, 2, 500);

  sheet.autoResizeColumns(1, 18);
  sheet.autoResizeColumns(20, 8);
  sheet.setColumnWidth(19, 18);
}

function applyMasterFormulas(sheet, startRow, endRow) {
  const formulas = [];
  for (let r = startRow; r <= endRow; r++) {
    formulas.push([`=IF(F${r}="";"";I${r}/F${r})`]);
  }
  sheet.getRange(startRow, 10, endRow - startRow + 1, 1).setFormulas(formulas);

  const fL = [], fNO = [], fPQR = [];
  for (let r = startRow; r <= endRow; r++) {
    fL.push([`=IF(J${r}="";"";CEILING(J${r}*(1+K${r});500))`]);
    fNO.push([
      `=IF(I${r}="";"";CEILING(I${r}*(1+M${r});1000))`,
      `=IF(N${r}="";"";N${r}/F${r})`
    ]);
    fPQR.push([
      `=IF(A${r}="";"";QUOTIENT(SUMIFS($AA$2:$AA$1000;$W$2:$W$1000;A${r};$U$2:$U$1000;"Masuk")-SUMIFS($AA$2:$AA$1000;$W$2:$W$1000;A${r};$U$2:$U$1000;"Keluar");F${r}))`,
      `=IF(A${r}="";"";MOD(SUMIFS($AA$2:$AA$1000;$W$2:$W$1000;A${r};$U$2:$U$1000;"Masuk")-SUMIFS($AA$2:$AA$1000;$W$2:$W$1000;A${r};$U$2:$U$1000;"Keluar");F${r}))`,
      `=IF(A${r}="";"";((P${r}*F${r})+Q${r})*J${r})`
    ]);
  }
  sheet.getRange(startRow, 12, fL.length, 1).setFormulas(fL);
  sheet.getRange(startRow, 14, fNO.length, 2).setFormulas(fNO);
  sheet.getRange(startRow, 16, fPQR.length, 3).setFormulas(fPQR);
}

function applyMutationFormulas(sheet, startRow, endRow) {
  const fWXY = [], fAA = [];
  for (let r = startRow; r <= endRow; r++) {
    fWXY.push([
      `=IF(V${r}="";"";IFERROR(INDEX($A$2:$A$200;MATCH(V${r};$G$2:$G$200;0));INDEX($A$2:$A$200;MATCH(V${r};$H$2:$H$200;0))))`,
      `=IF(W${r}="";"";INDEX($B$2:$B$200;MATCH(W${r};$A$2:$A$200;0)))`,
      `=IF(V${r}="";"";IF(COUNTIF($G$2:$G$200;V${r})>0;"Pcs";"Dus"))`
    ]);
    fAA.push([
      `=IF(Z${r}="";"";IF(Y${r}="Dus";Z${r}*INDEX($F$2:$F$200;MATCH(W${r};$A$2:$A$200;0));Z${r}))`
    ]);
  }
  sheet.getRange(startRow, 23, fWXY.length, 3).setFormulas(fWXY);
  sheet.getRange(startRow, 27, fAA.length, 1).setFormulas(fAA);
}

function fetchSupabase(table, query) {
  const url = `${SUPABASE_URL}/rest/v1/${table}?${query}`;
  const res = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`
    }
  });
  return JSON.parse(res.getContentText());
}

function syncFromSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    setupGudangSheet();
    sheet = ss.getSheetByName(SHEET_NAME);
  }

  const products = fetchSupabase('products', 'active=eq.true&order=name.asc');
  const barcodes = fetchSupabase('product_barcodes', 'select=*');
  const pUnits = fetchSupabase('product_units', 'select=*');
  const movements = fetchSupabase('stock_movements', 'order=created_at.asc');

  const bcByProd = {};
  barcodes.forEach((b) => {
    if (!bcByProd[b.product_id]) bcByProd[b.product_id] = [];
    bcByProd[b.product_id].push(b);
  });

  const factorByProd = {};
  pUnits.forEach((u) => {
    if (u.factor_to_base > 1) factorByProd[u.product_id] = u.factor_to_base;
  });

  const masterRows = products.map((p) => {
    const factor = factorByProd[p.id] || 1;
    const listBc = bcByProd[p.id] || [];
    const bcPcs = listBc.find((b) => b.unit_id === p.base_unit_id)?.barcode || '';
    const bcDus = listBc.find((b) => b.unit_id !== p.base_unit_id)?.barcode || '';
    const buyDus = (p.buy_price_last || 0) * factor;
    const marginPcs = p.buy_price_last > 0 ? Math.max(0, (p.sell_price - p.buy_price_last) / p.buy_price_last) : 0.35;

    return {
      left: [p.sku, p.name, p.brand || '', '', '', factor, bcPcs, bcDus, buyDus],
      marginPcs: marginPcs,
      marginDus: 0.2,
      primaryBc: bcPcs || bcDus || p.sku
    };
  });

  sheet.getRange('A2:I200').clearContent();
  sheet.getRange('T2:V500').clearContent();
  sheet.getRange('Z2:Z500').clearContent();

  if (masterRows.length > 0) {
    sheet.getRange(2, 1, masterRows.length, 9).setValues(masterRows.map((m) => m.left));
    sheet.getRange(2, 11, masterRows.length, 1).setValues(masterRows.map((m) => [m.marginPcs]));
    sheet.getRange(2, 13, masterRows.length, 1).setValues(masterRows.map((m) => [m.marginDus]));
  }

  const prodBcMap = {};
  products.forEach((p, idx) => { prodBcMap[p.id] = masterRows[idx].primaryBc; });

  const mutRows = movements
    .filter((m) => m.qty_base !== 0 && prodBcMap[m.product_id])
    .map((m) => {
      const d = new Date(m.created_at);
      const jenis = m.qty_base > 0 ? 'Masuk' : 'Keluar';
      return {
        tuv: [d, jenis, prodBcMap[m.product_id]],
        qty: [Math.abs(m.qty_base)]
      };
    });

  if (mutRows.length > 0) {
    sheet.getRange(2, 20, mutRows.length, 3).setValues(mutRows.map((r) => r.tuv));
    sheet.getRange(2, 26, mutRows.length, 1).setValues(mutRows.map((r) => r.qty));
  }

  SpreadsheetApp.getUi().alert(`Selesai! ${masterRows.length} barang & ${mutRows.length} mutasi berhasil ditarik.`);
}

function doGet() {
  syncFromSupabase();
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}

function doPost() {
  syncFromSupabase();
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
