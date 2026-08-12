-- MIGRASI: Tambah fitur Sales Order
-- Jalankan file ini di SQL Editor Supabase (atau psql) pada database yang SUDAH ADA.
-- Aman dijalankan berkali-kali (pakai IF NOT EXISTS).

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

ALTER TABLE shipments ADD COLUMN IF NOT EXISTS so_id INTEGER REFERENCES sales_orders(id);
ALTER TABLE shipment_items ADD COLUMN IF NOT EXISTS so_item_id INTEGER REFERENCES sales_order_items(id);

CREATE INDEX IF NOT EXISTS idx_so_items_so ON sales_order_items(so_id);
CREATE INDEX IF NOT EXISTS idx_shipments_so ON shipments(so_id);
