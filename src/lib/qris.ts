/**
 * qris.ts
 * Konversi QRIS Statis (EMVCo) menjadi QRIS Dinamis dengan nominal otomatis + CRC16-CCITT.
 */

export function crc16ccitt(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Mengubah string QRIS statis menjadi QRIS dinamis dengan nominal transaksi (Tag 54)
 * dan menghitung ulang checksum CRC16 (Tag 63).
 */
export function buildDynamicQris(staticPayload: string, amount: number): string {
  const raw = staticPayload.trim();
  if (!raw || !raw.startsWith('000201')) return raw;

  const amt = Math.max(0, Math.round(amount));
  // Hapus Tag 63 (CRC) di akhir jika ada
  const crcIdx = raw.lastIndexOf('6304');
  let body = crcIdx >= 0 ? raw.slice(0, crcIdx) : raw;

  // Ubah Point of Initiation Method: 010211 (statis) -> 010212 (dinamis)
  body = body.replace(/^000201010211/, '000201010212');

  // Parse TLV sederhana untuk mengganti / menyisipkan Tag 54 (Transaction Amount)
  const fields: Array<{ tag: string; value: string }> = [];
  let pos = 0;
  while (pos + 4 <= body.length) {
    const tag = body.slice(pos, pos + 2);
    const len = parseInt(body.slice(pos + 2, pos + 4), 10);
    if (isNaN(len) || pos + 4 + len > body.length) break;
    const value = body.slice(pos + 4, pos + 4 + len);
    if (tag !== '54') {
      fields.push({ tag, value });
    }
    pos += 4 + len;
  }

  // Jika parsing TLV gagal, fallback ke string asli
  if (fields.length === 0 || pos !== body.length) {
    return raw;
  }

  if (amt > 0) {
    const amtStr = String(amt);
    // Sisipkan Tag 54 sebelum Tag 58 (Country Code)
    const idx58 = fields.findIndex((f) => f.tag === '58');
    const tag54 = { tag: '54', value: amtStr };
    if (idx58 >= 0) fields.splice(idx58, 0, tag54);
    else fields.push(tag54);
  }

  const rebuilt =
    fields.map((f) => `${f.tag}${String(f.value.length).padStart(2, '0')}${f.value}`).join('') +
    '6304';

  return rebuilt + crc16ccitt(rebuilt);
}
