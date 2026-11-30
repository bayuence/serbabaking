import Dexie, { type Table } from 'dexie';
import type {
  AuditLog,
  Category,
  Customer,
  Product,
  ProductBarcode,
  ProductUnit,
  Receipt,
  ReceiptItem,
  Sale,
  SaleItem,
  SettingItem,
  StockBatch,
  StockMovement,
  Supplier,
  Unit,
  User,
} from '../types/models';

export class MitarasaDB extends Dexie {
  users!: Table<User, string>;
  categories!: Table<Category, string>;
  units!: Table<Unit, string>;
  products!: Table<Product, string>;
  product_barcodes!: Table<ProductBarcode, string>;
  product_units!: Table<ProductUnit, string>;
  suppliers!: Table<Supplier, string>;
  customers!: Table<Customer, string>;
  receipts!: Table<Receipt, string>;
  receipt_items!: Table<ReceiptItem, string>;
  stock_batches!: Table<StockBatch, string>;
  sales!: Table<Sale, string>;
  sale_items!: Table<SaleItem, string>;
  stock_movements!: Table<StockMovement, string>;
  settings!: Table<SettingItem, string>;
  audit_logs!: Table<AuditLog, string>;

  constructor() {
    super('serba_baking_mitarasa');
    this.version(1).stores({
      users: 'id, email, role, active',
      categories: 'id, name',
      units: 'id, name',
      products: 'id, sku, name, category_id, active',
      product_barcodes: 'id, product_id, barcode, unit_id',
      product_units: 'id, product_id, unit_id',
      suppliers: 'id, name',
      customers: 'id, name, type',
      receipts: 'id, supplier_id, invoice_no, received_at',
      receipt_items: 'id, receipt_id, product_id',
      stock_batches: 'id, product_id, expiry_date, qty_remaining_base',
      sales: 'id, invoice_no, customer_id, sold_at, status',
      sale_items: 'id, sale_id, product_id',
      stock_movements: 'id, product_id, batch_id, type, ref_id, created_at, synced',
      settings: 'key',
      audit_logs: 'id, user_id, entity, created_at',
    });
  }
}

export const db = new MitarasaDB();
