-- Jalankan file ini di SQL Editor Supabase (atau psql) sebelum menjalankan aplikasi.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  nama VARCHAR(100) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin','gudang','sopir','viewer')),
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  kode VARCHAR(50) UNIQUE NOT NULL,
  nama VARCHAR(150) NOT NULL,
  kategori VARCHAR(20) NOT NULL CHECK (kategori IN ('Mesin','Sparepart')),
  satuan VARCHAR(20) NOT NULL,
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS batches (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  tanggal DATE NOT NULL,
  qty_masuk NUMERIC NOT NULL CHECK (qty_masuk > 0),
  qty_sisa NUMERIC NOT NULL CHECK (qty_sisa >= 0),
  harga NUMERIC NOT NULL CHECK (harga >= 0),
  supplier VARCHAR(150),
  no_po VARCHAR(50),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shipments (
  id SERIAL PRIMARY KEY,
  no_sj VARCHAR(50) UNIQUE NOT NULL,
  tanggal DATE NOT NULL,
  customer VARCHAR(150) NOT NULL,
  alamat TEXT,
  no_polisi VARCHAR(20),
  sopir VARCHAR(100),
  catatan TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shipment_items (
  id SERIAL PRIMARY KEY,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty NUMERIC NOT NULL CHECK (qty > 0)
);

CREATE TABLE IF NOT EXISTS shipment_batch_detail (
  id SERIAL PRIMARY KEY,
  shipment_item_id INTEGER NOT NULL REFERENCES shipment_items(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  qty NUMERIC NOT NULL CHECK (qty > 0),
  harga NUMERIC NOT NULL
);

-- ================= SALES ORDER =================
CREATE TABLE IF NOT EXISTS sales_orders (
  id SERIAL PRIMARY KEY,
  no_so VARCHAR(50) UNIQUE NOT NULL,
  tanggal DATE NOT NULL,
  customer VARCHAR(150) NOT NULL,
  alamat TEXT,
  catatan TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','confirmed','partial','fulfilled','cancelled')),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sales_order_items (
  id SERIAL PRIMARY KEY,
  so_id INTEGER NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty NUMERIC NOT NULL CHECK (qty > 0),
  harga_jual NUMERIC NOT NULL DEFAULT 0,
  qty_terkirim NUMERIC NOT NULL DEFAULT 0 CHECK (qty_terkirim >= 0)
);

-- Hubungkan Surat Jalan ke Sales Order asalnya (nullable -> tetap boleh buat SJ tanpa SO)
ALTER TABLE shipments ADD COLUMN IF NOT EXISTS so_id INTEGER REFERENCES sales_orders(id);
ALTER TABLE shipment_items ADD COLUMN IF NOT EXISTS so_item_id INTEGER REFERENCES sales_order_items(id);

CREATE INDEX IF NOT EXISTS idx_batches_item ON batches(item_id);
CREATE INDEX IF NOT EXISTS idx_shipment_items_shipment ON shipment_items(shipment_id);
CREATE INDEX IF NOT EXISTS idx_batch_detail_shipment_item ON shipment_batch_detail(shipment_item_id);
CREATE INDEX IF NOT EXISTS idx_so_items_so ON sales_order_items(so_id);
CREATE INDEX IF NOT EXISTS idx_shipments_so ON shipments(so_id);
