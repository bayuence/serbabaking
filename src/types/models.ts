export type UserRole = 'owner' | 'staff';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  pin: string;
  active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
}

export interface Unit {
  id: string;
  name: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category_id: string;
  brand: string;
  base_unit_id: string;
  buy_price_last: number;
  sell_price: number;
  wholesale_price: number;
  min_stock: number;
  track_expiry: boolean;
  active: boolean;
  display_qty?: number;
  supplier_id?: string;
  sales_name?: string;
  supplier_links?: Array<{ supplier_id: string; sales_name?: string }>;
  photo_url?: string;
  created_at: string;
  updated_at?: string;
  updated_by?: string;
  last_audit_status?: 'sesuai' | 'hilang';
  last_audit_lost_qty?: number;
  last_audit_at?: string;
  last_audit_by?: string;
}

export interface ProductBarcode {
  id: string;
  product_id: string;
  barcode: string;
  unit_id: string;
  qty_per_scan: number;
}

export interface ProductUnit {
  id: string;
  product_id: string;
  unit_id: string;
  factor_to_base: number;
  buy_price?: number;
  sell_price?: number;
}

export interface SupplierSalesRep {
  id: string;
  name: string;
  phone?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address: string;
  note: string;
  type?: 'distributor' | 'sales_brand';
  brand?: string;
  sales_list?: SupplierSalesRep[];
  distributor_ids?: string[];
}

export type CustomerType = 'umum' | 'langganan' | 'reseller';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  type: CustomerType;
  note: string;
}

export interface Receipt {
  id: string;
  supplier_id?: string;
  invoice_no: string;
  received_at: string;
  total: number;
  paid: number;
  note: string;
  created_by: string;
}

export interface ReceiptItem {
  id: string;
  receipt_id: string;
  product_id: string;
  unit_id: string;
  qty: number;
  qty_base: number;
  buy_price: number;
  batch_no: string;
  expiry_date?: string;
}

export interface StockBatch {
  id: string;
  product_id: string;
  batch_no: string;
  expiry_date?: string;
  qty_remaining_base: number;
  buy_price: number;
  receipt_item_id?: string;
}

export type PaymentMethod = 'tunai' | 'qris' | 'transfer' | 'kasbon';
export type SaleStatus = 'paid' | 'debt' | 'void';

export interface Sale {
  id: string;
  invoice_no: string;
  customer_id?: string;
  sold_at: string;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: PaymentMethod;
  paid_amount: number;
  change_amount: number;
  status: SaleStatus;
  note: string;
  created_by: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string;
  unit_id: string;
  qty: number;
  qty_base: number;
  sell_price: number;
  cogs: number;
  batch_id?: string;
}

export type StockMovementType =
  | 'in'
  | 'out'
  | 'adjust'
  | 'return_in'
  | 'return_out'
  | 'opname';

export interface StockMovement {
  id: string;
  product_id: string;
  batch_id?: string;
  type: StockMovementType;
  qty_base: number;
  ref_type: string;
  ref_id: string;
  reason: string;
  created_by: string;
  created_at: string;
  synced: boolean;
  reported_qty?: number;
  resolved?: boolean;
  resolved_at?: string;
  resolved_by?: string;
}

export interface SettingItem {
  key: string;
  value: string;
}

export interface AuditLog {
  id: string;
  user_id: string;
  action: string;
  entity: string;
  entity_id: string;
  detail: string;
  created_at: string;
}
