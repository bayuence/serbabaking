CREATE TABLE IF NOT EXISTS categories (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS units (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS suppliers (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(64) DEFAULT '',
  address TEXT,
  note TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customers (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(64) DEFAULT '',
  type VARCHAR(32) DEFAULT 'umum',
  note TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(64) PRIMARY KEY,
  sku VARCHAR(128) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category_id VARCHAR(64) DEFAULT '',
  brand VARCHAR(128) DEFAULT '',
  base_unit_id VARCHAR(64) DEFAULT '',
  buy_price_last DOUBLE DEFAULT 0,
  sell_price DOUBLE DEFAULT 0,
  wholesale_price DOUBLE DEFAULT 0,
  min_stock DOUBLE DEFAULT 5,
  track_expiry TINYINT(1) DEFAULT 1,
  active TINYINT(1) DEFAULT 1,
  display_qty DOUBLE DEFAULT 0,
  supplier_id VARCHAR(64) DEFAULT NULL,
  sales_name VARCHAR(255) DEFAULT NULL,
  supplier_links LONGTEXT DEFAULT NULL,
  photo_url TEXT,
  created_at VARCHAR(64) DEFAULT NULL,
  updated_at VARCHAR(64) DEFAULT NULL,
  updated_by VARCHAR(64) DEFAULT NULL,
  last_audit_status VARCHAR(32) DEFAULT NULL,
  last_audit_lost_qty DOUBLE DEFAULT NULL,
  last_audit_at VARCHAR(64) DEFAULT NULL,
  last_audit_by VARCHAR(64) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_barcodes (
  id VARCHAR(64) PRIMARY KEY,
  product_id VARCHAR(64) NOT NULL,
  barcode VARCHAR(128) NOT NULL,
  unit_id VARCHAR(64) NOT NULL,
  qty_per_scan DOUBLE DEFAULT 1,
  INDEX idx_pb_product (product_id),
  INDEX idx_pb_barcode (barcode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_units (
  id VARCHAR(64) PRIMARY KEY,
  product_id VARCHAR(64) NOT NULL,
  unit_id VARCHAR(64) NOT NULL,
  factor_to_base DOUBLE DEFAULT 1,
  buy_price DOUBLE DEFAULT NULL,
  sell_price DOUBLE DEFAULT NULL,
  INDEX idx_pu_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS receipts (
  id VARCHAR(64) PRIMARY KEY,
  supplier_id VARCHAR(64) DEFAULT NULL,
  invoice_no VARCHAR(128) DEFAULT '',
  received_at VARCHAR(64) NOT NULL,
  total_cost DOUBLE DEFAULT 0,
  note TEXT,
  created_by VARCHAR(64) DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS receipt_items (
  id VARCHAR(64) PRIMARY KEY,
  receipt_id VARCHAR(64) NOT NULL,
  product_id VARCHAR(64) NOT NULL,
  unit_id VARCHAR(64) NOT NULL,
  qty DOUBLE DEFAULT 0,
  qty_base DOUBLE DEFAULT 0,
  buy_price DOUBLE DEFAULT 0,
  batch_no VARCHAR(128) DEFAULT '',
  expiry_date VARCHAR(64) DEFAULT NULL,
  INDEX idx_ri_receipt (receipt_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stock_batches (
  id VARCHAR(64) PRIMARY KEY,
  product_id VARCHAR(64) NOT NULL,
  batch_no VARCHAR(128) DEFAULT '',
  expiry_date VARCHAR(64) DEFAULT NULL,
  qty_remaining_base DOUBLE DEFAULT 0,
  buy_price DOUBLE DEFAULT 0,
  received_at VARCHAR(64) DEFAULT NULL,
  INDEX idx_sb_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sales (
  id VARCHAR(64) PRIMARY KEY,
  invoice_no VARCHAR(128) DEFAULT '',
  customer_id VARCHAR(64) DEFAULT NULL,
  sold_at VARCHAR(64) NOT NULL,
  subtotal DOUBLE DEFAULT 0,
  discount DOUBLE DEFAULT 0,
  total DOUBLE DEFAULT 0,
  payment_method VARCHAR(32) DEFAULT 'tunai',
  paid_amount DOUBLE DEFAULT 0,
  change_amount DOUBLE DEFAULT 0,
  status VARCHAR(32) DEFAULT 'paid',
  note TEXT,
  created_by VARCHAR(64) DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sale_items (
  id VARCHAR(64) PRIMARY KEY,
  sale_id VARCHAR(64) NOT NULL,
  product_id VARCHAR(64) NOT NULL,
  unit_id VARCHAR(64) NOT NULL,
  qty DOUBLE DEFAULT 0,
  qty_base DOUBLE DEFAULT 0,
  sell_price DOUBLE DEFAULT 0,
  cogs_total DOUBLE DEFAULT 0,
  INDEX idx_si_sale (sale_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stock_movements (
  id VARCHAR(64) PRIMARY KEY,
  product_id VARCHAR(64) NOT NULL,
  batch_id VARCHAR(64) DEFAULT '',
  type VARCHAR(32) NOT NULL,
  qty_base DOUBLE DEFAULT 0,
  ref_type VARCHAR(64) DEFAULT '',
  ref_id VARCHAR(64) DEFAULT '',
  reason TEXT,
  division VARCHAR(128) DEFAULT NULL,
  taken_by VARCHAR(128) DEFAULT NULL,
  resolved TINYINT(1) DEFAULT NULL,
  created_by VARCHAR(64) DEFAULT '',
  created_at VARCHAR(64) NOT NULL,
  INDEX idx_sm_product (product_id),
  INDEX idx_sm_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) DEFAULT '',
  action VARCHAR(64) NOT NULL,
  entity VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) DEFAULT '',
  detail TEXT,
  created_at VARCHAR(64) NOT NULL,
  INDEX idx_al_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(128) PRIMARY KEY,
  `value` LONGTEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
