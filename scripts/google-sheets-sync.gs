const SUPABASE_URL = 'https://zmiegiaxbriqqfwwnrmd.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InptaWVnaWF4YnJpcXFmd3ducm1kIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQ1NzY4MTgsImV4cCI6MjA4MDE1MjgxOH0.1q91-J6372_3013347254659';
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

function setupAllSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sMaster = getOrCreateSheet(ss, SHEET_MASTER);
  const sMutasi = getOrCreateSheet(ss, SHEET_MUTASI);
  const sStok = getOrCreateSheet(ss, SHEET_STOK);

  setupMasterSheet(sMaster);
  setupMutasiSheet(sMutasi);
  setupStokSheet(sStok);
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
  styleBannerAndKpi(sheet, 'MASTER BARANG — KATALOG, SUPPLIER, BARCODE & HARGA JUAL', 15);

  // KPI Baris 3
  sheet.getRange('A3').setValue('Total Jenis Barang (SKU)').setFontSize(9).setFontColor('#475569');
  sheet.getRange('B3').setFormula('=COUNTA(A7:A200)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('#,##0');
  sheet.getRange('C3').setValue('Rata-Rata Harga Beli / Dus').setFontSize(9).setFontColor('#475569');
  sheet.getRange('D3').setFormula('=IFERROR(AVERAGE(I7:I200);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');
  sheet.getRange('F3').setValue('Rata-Rata Margin Pcs').setFontSize(9).setFontColor('#475569');
  sheet.getRange('G3').setFormula('=IFERROR(AVERAGE(K7:K200);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('0.0%');
  sheet.getRange('I3').setValue('Rata-Rata Harga Jual Pcs').setFontSize(9).setFontColor('#475569');
  sheet.getRange('J3').setFormula('=IFERROR(AVERAGE(L7:L200);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');
  sheet.getRange('L3').setValue('Rata-Rata Harga Jual Dus').setFontSize(9).setFontColor('#475569');
  sheet.getRange('N3').setFormula('=IFERROR(AVERAGE(N7:N200);0)').setBackground('#f1f5f9').setFontWeight('bold').setHorizontalAlignment('right').setNumberFormat('"Rp"#,##0');

  // Group Headers Baris 5
  const groups = [
    [1, 5, 'IDENTITAS PRODUK & SUPPLIER'],
    [6, 3, 'SATUAN & BARCODE (FORMAT TEKS)'],
    [9, 7, 'HARGA BELI, MARGIN & HARGA JUAL (ECERAN & DUS)']
  ];
  groups.forEach(([col, span, text]) => {
    sheet.getRange(5, col, 1, span).merge().setValue(text)
      .setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
  });

  // Column Headers Baris 6
  const headers = [
    'Kode Barang', 'Nama Barang', 'Merek', 'Nama Supplier', 'No HP Supplier',
    'Isi / Dus', 'Barcode Pcs', 'Barcode Dus',
    'Harga Beli / Dus', 'Modal / Pcs (Auto)', 'Margin Pcs (%)',
    'Harga Jual Pcs (Auto)', 'Margin Dus (%)', 'Harga Jual Dus (Auto)', 'Jatuhnya / Pcs (Auto)'
  ];
  sheet.getRange(6, 1, 1, 15).setValues([headers])
    .setBackground('#334155').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');

  // Format kolom
  sheet.getRange('E7:E200').setNumberFormat('@');
  sheet.getRange('G7:H200').setNumberFormat('@');
  sheet.getRange('I7:J200').setNumberFormat('"Rp"#,##0');
  sheet.getRange('K7:K200').setNumberFormat('0.0%');
  sheet.getRange('L7:L200').setNumberFormat('"Rp"#,##0');
  sheet.getRange('M7:M200').setNumberFormat('0.0%');
  sheet.getRange('N7:O200').setNumberFormat('"Rp"#,##0');

  // Warna lembut kolom Auto & Margin
  sheet.getRange('J7:J200').setBackground('#f8fafc');
  sheet.getRange('L7:L200').setBackground('#f8fafc');
  sheet.getRange('M7:M200').setBackground('#fef9c3');
  sheet.getRange('N7:O200').setBackground('#f8fafc');

  // Rumus Baris 7..200
  const fJ = [], fL = [], fNO = [];
  for (let r = 7; r <= 200; r++) {
    fJ.push([`=IF(F${r}="";"";I${r}/F${r})`]);
    fL.push([`=IF(J${r}="";"";CEILING(J${r}*(1+K${r});500))`]);
    fNO.push([
      `=IF(I${r}="";"";CEILING(I${r}*(1+M${r});1000))`,
      `=IF(N${r}="";"";N${r}/F${r})`
    ]);
  }
  sheet.getRange(7, 10, fJ.length, 1).setFormulas(fJ);
  sheet.getRange(7, 12, fL.length, 1).setFormulas(fL);
  sheet.getRange(7, 14, fNO.length, 2).setFormulas(fNO);

  // Lebar kolom rapi agar tidak terpotong
  const widths = [110, 220, 110, 150, 125, 75, 135, 135, 125, 115, 95, 125, 95, 130, 125];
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
  if (!ss.getSheetByName(SHEET_MASTER) || !ss.getSheetByName(SHEET_MUTASI) || !ss.getSheetByName(SHEET_STOK)) {
    setupAllSheets();
  }
  const sMaster = ss.getSheetByName(SHEET_MASTER);
  const sMutasi = ss.getSheetByName(SHEET_MUTASI);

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

  sMaster.getRange('A7:I200').clearContent();
  if (masterRows.length > 0) {
    sMaster.getRange(7, 1, masterRows.length, 9).setValues(masterRows.map((m) => m.left));
    sMaster.getRange(7, 11, masterRows.length, 1).setValues(masterRows.map((m) => [m.marginPcs]));
    sMaster.getRange(7, 13, masterRows.length, 1).setValues(masterRows.map((m) => [m.marginDus]));
  }

  const prodBcMap = {};
  products.forEach((p, idx) => { prodBcMap[p.id] = masterRows[idx].primaryBc; });

  const mutRows = movements
    .filter((m) => m.qty_base !== 0 && prodBcMap[m.product_id])
    .map((m) => {
      const d = new Date(m.created_at);
      const jenis = m.qty_base > 0 ? 'Masuk' : 'Keluar';
      return {
        abc: [d, jenis, prodBcMap[m.product_id]],
        g: [Math.abs(m.qty_base)],
        i: [m.reason || '']
      };
    });

  sMutasi.getRange('A7:C500').clearContent();
  sMutasi.getRange('G7:G500').clearContent();
  sMutasi.getRange('I7:I500').clearContent();

  if (mutRows.length > 0) {
    sMutasi.getRange(7, 1, mutRows.length, 3).setValues(mutRows.map((r) => r.abc));
    sMutasi.getRange(7, 7, mutRows.length, 1).setValues(mutRows.map((r) => r.g));
    sMutasi.getRange(7, 9, mutRows.length, 1).setValues(mutRows.map((r) => r.i));
  }
}

function doGet() {
  syncFromSupabase();
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}

function doPost() {
  syncFromSupabase();
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
