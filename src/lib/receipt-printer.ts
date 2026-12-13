/**
 * receipt-printer.ts
 * Formatter & printer struk thermal 58mm (ESC/POS Bluetooth & Pratinjau Web).
 * - Lebar 58mm = maksimal 32 karakter/baris (80mm = 48 karakter/baris)
 * - wrapAndCenter agar tidak memotong kata & selalu rata tengah
 * - Bersihkan non-breaking space (\u00A0) sebelum kirim ke printer Bluetooth
 * - Render tulisan Arab ke ESC/POS monochrome raster (GS v 0) 384x30px, chunk 20 byte
 */

export const ARABIC_FOOTER = 'الْحَمْدُ لِلَّهِ جَزَاكُمُ اللَّهُ خَيْرًا';
export const ARABIC_TAG_START = '<<ARABIC>>';
export const ARABIC_TAG_END = '<<END>>';

export interface ReceiptItemLine {
  name: string;
  qtyText: string;
  unitPriceText?: string;
  subtotalText?: string;
  sku?: string;
}

export interface ReceiptPrintData {
  headerTitle: string;
  address?: string;
  phone?: string;
  dateText: string;
  cashierName?: string;
  customerName?: string;
  invoiceNo?: string;
  items: ReceiptItemLine[];
  totalText?: string;
  paymentLabel?: string;
  paidText?: string;
  changeText?: string;
  note?: string;
  footerNote?: string;
  paperSize?: '58mm' | '80mm';
  showPrice?: boolean;
  showCashier?: boolean;
  showSku?: boolean;
  showNote?: boolean;
}

/** Bersihkan spasi non-breaking (\u00A0) dari Intl.NumberFormat agar tidak rusak di thermal */
export function cleanThermalText(text: string): string {
  return text.replace(/\u00A0/g, ' ');
}

/** Ringkas frasa 33 huruf menjadi 31 huruf agar pas 1 baris 32 karakter */
export function normalizeFooterText(text: string): string {
  return text.replace(/Terima kasih atas kunjungan Anda!/gi, 'Terima kasih atas kunjungannya!');
}

/** Bungkus teks per kata (tanpa memotong kata) dan ratakan tengah sesuai lebar karakter */
export function wrapAndCenter(text: string, width = 32): string[] {
  const cleaned = cleanThermalText(text).trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= width) {
        current += ' ' + word;
      } else {
        lines.push(centerLine(current, width));
        current = word;
      }
    }
    if (current) lines.push(centerLine(current, width));
  }
  return lines;
}

function centerLine(line: string, width: number): string {
  if (line.length >= width) return line;
  const padLeft = Math.floor((width - line.length) / 2);
  return ' '.repeat(padLeft) + line;
}

/** Buat 1 baris sejajar kiri-kanan (nama item di kiri, subtotal di kanan, total width karakter) */
export function formatItemLine(left: string, right: string, width = 32): string {
  const l = cleanThermalText(left).trim();
  const r = cleanThermalText(right).trim();
  if (!r) return l.slice(0, width);
  const maxLeft = Math.max(1, width - r.length - 1);
  const trimmedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
  const spaces = Math.max(1, width - trimmedLeft.length - r.length);
  return trimmedLeft + ' '.repeat(spaces) + r;
}

/** Susun teks struk siap kirim ke ESC/POS Bluetooth (dengan tag <<ARABIC>>...<<END>>) */
export function buildReceiptText(data: ReceiptPrintData): string {
  const width = data.paperSize === '80mm' ? 48 : 32;
  const sep = '-'.repeat(width);
  const out: string[] = [];

  // Header (rata tengah, wrap per kata)
  out.push(...wrapAndCenter(data.headerTitle || 'SERBA BAKING MITARASA', width));
  if (data.address) out.push(...wrapAndCenter(data.address, width));
  if (data.phone) out.push(...wrapAndCenter(`WA: ${data.phone}`, width));
  out.push(sep);

  // Meta
  out.push(formatItemLine('Tanggal', data.dateText, width));
  if (data.invoiceNo) out.push(formatItemLine('No. Struk', data.invoiceNo, width));
  if (data.showCashier !== false && data.cashierName) {
    out.push(formatItemLine('Petugas', data.cashierName, width));
  }
  if (data.customerName) {
    out.push(formatItemLine('Pelanggan', data.customerName, width));
  }
  out.push(sep);

  // Item: baris 1 = nama barang, baris 2 = jumlah x harga (kiri) & subtotal (kanan)
  for (const item of data.items) {
    out.push(cleanThermalText(item.name).slice(0, width));
    if (data.showPrice !== false && item.subtotalText) {
      const detail = item.unitPriceText ? `${item.qtyText} x ${item.unitPriceText}` : item.qtyText;
      out.push(formatItemLine(detail, item.subtotalText, width));
    } else if (item.qtyText) {
      out.push(cleanThermalText(item.qtyText).slice(0, width));
    }
    if (data.showSku && item.sku) {
      out.push(cleanThermalText(item.sku).slice(0, width));
    }
  }

  if (data.showPrice !== false && data.totalText) {
    out.push(sep);
    out.push(formatItemLine('TOTAL', data.totalText, width));
    if (data.paidText) {
      out.push(formatItemLine(data.paymentLabel || 'Bayar', data.paidText, width));
    }
    if (data.changeText) {
      out.push(formatItemLine('Kembali', data.changeText, width));
    }
  }

  if (data.showNote !== false && data.note) {
    out.push(sep);
    out.push(...wrapAndCenter(`Catatan: ${data.note}`, width));
  }

  out.push(sep);
  if (data.footerNote) {
    out.push(...wrapAndCenter(normalizeFooterText(data.footerNote), width));
  }

  // Tulisan Arab di paling bawah struk (akan dirender sebagai raster ESC/POS)
  out.push(`${ARABIC_TAG_START}${ARABIC_FOOTER}${ARABIC_TAG_END}`);

  return cleanThermalText(out.join('\n'));
}

/**
 * Konversi teks Arab menjadi byte raster monokrom ESC/POS (GS v 0):
 * - Canvas 384px (48 bytes) x 30px
 * - Background #ffffff, teks #000000, RTL, bold 22px "Segoe UI", Tahoma, Arial, sans-serif
 */
export function renderArabicToEscPosRaster(text: string): Uint8Array {
  const width = 384;
  const height = 30;
  const widthBytes = width / 8; // 48 bytes

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8Array(0);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#000000';
  ctx.font = 'bold 22px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillText(text, width / 2, height / 2);

  const imgData = ctx.getImageData(0, 0, width, height).data;
  // Header GS v 0 m xL xH yL yH (8 bytes) + bitmap data
  const header = [
    0x1d, 0x76, 0x30, 0x00,
    widthBytes & 0xff, (widthBytes >> 8) & 0xff,
    height & 0xff, (height >> 8) & 0xff,
  ];
  const raster = new Uint8Array(header.length + widthBytes * height);
  raster.set(header, 0);

  let offset = header.length;
  for (let y = 0; y < height; y++) {
    for (let xByte = 0; xByte < widthBytes; xByte++) {
      let byteVal = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = xByte * 8 + bit;
        const idx = (y * width + x) * 4;
        const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
        if (lum < 160) {
          byteVal |= 0x80 >> bit;
        }
      }
      raster[offset++] = byteVal;
    }
  }
  return raster;
}

/** Kirim byte ke karakteristik Bluetooth per 20 byte (aman untuk BLE MTU) */
async function writeBleChunks(
  characteristic: { writeValue: (v: BufferSource) => Promise<void> },
  bytes: Uint8Array,
  chunkSize = 20
): Promise<void> {
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.slice(i, i + chunkSize);
    await characteristic.writeValue(chunk);
    if (bytes.length > 60) {
      await new Promise((r) => setTimeout(r, 12));
    }
  }
}

type BleDeviceLike = {
  name?: string;
  addEventListener?: (ev: string, fn: () => void) => void;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{
      getPrimaryServices: () => Promise<Array<{
        getCharacteristics: () => Promise<Array<{
          properties: { write?: boolean; writeWithoutResponse?: boolean };
          writeValue: (v: BufferSource) => Promise<void>;
        }>>;
      }>>;
    }>;
  };
};

type BleWriteChar = { writeValue: (v: BufferSource) => Promise<void> };

let cachedDevice: BleDeviceLike | null = null;
let cachedPrinterChar: BleWriteChar | null = null;
let cachedPrinterName = '';

export function getConnectedPrinterName(): string {
  return cachedPrinterChar ? cachedPrinterName : '';
}

async function resolveWriteChar(device: BleDeviceLike): Promise<BleWriteChar> {
  const server = await device.gatt?.connect();
  if (!server) throw new Error('Gagal terhubung ke printer Bluetooth.');

  const services = await server.getPrimaryServices();
  let writeChar: BleWriteChar | null = null;
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) {
        writeChar = ch;
        break;
      }
    }
    if (writeChar) break;
  }
  if (!writeChar) throw new Error('Karakteristik write printer Bluetooth tidak ditemukan.');
  return writeChar;
}

export async function connectBluetoothPrinter(): Promise<string> {
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (opts: unknown) => Promise<BleDeviceLike>;
    };
  };

  if (!nav.bluetooth) {
    throw new Error('Browser ini belum mendukung Web Bluetooth. Gunakan Chrome di Android/Desktop.');
  }

  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [
      '000018f0-0000-1000-8000-00805f9b34fb',
      'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
      '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    ],
  });

  device.addEventListener?.('gattserverdisconnected', () => {
    cachedPrinterChar = null;
    window.dispatchEvent(new CustomEvent('serbabaking:printer-changed'));
  });

  cachedDevice = device;
  cachedPrinterChar = await resolveWriteChar(device);
  cachedPrinterName = device.name || 'Printer Bluetooth';
  window.dispatchEvent(new CustomEvent('serbabaking:printer-changed'));
  return cachedPrinterName;
}

/** Cetak teks struk (termasuk tag <<ARABIC>>...<<END>>) ke printer thermal Bluetooth ESC/POS */
export async function printReceiptBluetooth(rawText: string): Promise<void> {
  if (!cachedPrinterChar || (cachedDevice?.gatt && !cachedDevice.gatt.connected)) {
    if (cachedDevice) {
      // Auto-reconnect ke printer yang sama tanpa popup pairing ulang
      cachedPrinterChar = await resolveWriteChar(cachedDevice);
      window.dispatchEvent(new CustomEvent('serbabaking:printer-changed'));
    } else {
      await connectBluetoothPrinter();
    }
  }
  const writeChar = cachedPrinterChar;
  if (!writeChar) throw new Error('Printer Bluetooth belum terhubung.');

  const encoder = new TextEncoder();
  const cleaned = cleanThermalText(rawText);

  // Reset printer (ESC @)
  await writeBleChunks(writeChar, new Uint8Array([0x1b, 0x40]));

  // Pisahkan teks biasa dan blok <<ARABIC>>...<<END>>
  const regex = /<<ARABIC>>([\s\S]*?)<<END>>/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    const before = cleaned.slice(lastIdx, match.index);
    if (before) {
      await writeBleChunks(writeChar, encoder.encode(before));
    }
    const arabicText = match[1].trim();
    if (arabicText) {
      const raster = renderArabicToEscPosRaster(arabicText);
      if (raster.length > 0) {
        await writeBleChunks(writeChar, raster, 20);
      }
    }
    lastIdx = match.index + match[0].length;
  }

  const tail = cleaned.slice(lastIdx);
  if (tail) {
    await writeBleChunks(writeChar, encoder.encode(tail));
  }

  // Feed 4x Line Feed agar tulisan Arab naik melewati pemotong kertas dan tidak terpotong
  await writeBleChunks(writeChar, new Uint8Array([0x0a, 0x0a, 0x0a, 0x0a]));
}
