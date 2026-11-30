import { describe, expect, it } from 'vitest';
import { sortBatchesFEFO } from './ledger';
import type { StockBatch } from '../types/models';

describe('sortBatchesFEFO', () => {
  it('mengurutkan batch dengan tanggal kadaluarsa terdekat lebih dulu', () => {
    const batches: StockBatch[] = [
      { id: 'b-no-exp', product_id: 'p1', batch_no: 'B3', qty_remaining_base: 5, buy_price: 1000 },
      { id: 'b-late', product_id: 'p1', batch_no: 'B2', expiry_date: '2026-12-30', qty_remaining_base: 5, buy_price: 1000 },
      { id: 'b-soon', product_id: 'p1', batch_no: 'B1', expiry_date: '2026-06-15', qty_remaining_base: 5, buy_price: 1000 },
    ];

    const sorted = sortBatchesFEFO(batches);
    expect(sorted.map((b) => b.id)).toEqual(['b-soon', 'b-late', 'b-no-exp']);
  });
});
