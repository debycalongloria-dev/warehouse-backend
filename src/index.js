import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";
import { signToken, authMiddleware, requireRole } from "./auth.js";

dotenv.config();

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : "*" }));
app.use(express.json());

const ROLES = ["admin", "gudang", "sopir", "viewer"];

// ================= AUTH =================
app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username & password wajib diisi." });
    }
    const { rows } = await pool.query("SELECT * FROM users WHERE username=$1", [username]);
    const user = rows[0];
    if (!user) return res.status(401).json({ error: "Username atau password salah." });
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: "Username atau password salah." });
    const token = signToken(user);
    res.json({ token, user: { id: user.id, username: user.username, nama: user.nama, role: user.role } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Gagal login, coba lagi." });
  }
});

app.get("/api/auth/me", authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

// ================= USERS (admin only) =================
app.get("/api/users", authMiddleware, requireRole("admin"), async (req, res) => {
  const { rows } = await pool.query(
    "SELECT id, username, nama, role, created_at FROM users ORDER BY id"
  );
  res.json(rows);
});

app.post("/api/users", authMiddleware, requireRole("admin"), async (req, res) => {
  const { username, password, nama, role } = req.body;
  if (!username || !password || !nama || !role) {
    return res.status(400).json({ error: "Semua field wajib diisi." });
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: "Role tidak valid." });
  if (password.length < 6) return res.status(400).json({ error: "Password minimal 6 karakter." });
  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      "INSERT INTO users (username, password_hash, nama, role) VALUES ($1,$2,$3,$4) RETURNING id, username, nama, role",
      [username, hash, nama, role]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "Username sudah dipakai." });
    console.error(e);
    res.status(500).json({ error: "Gagal membuat user." });
  }
});

app.put("/api/users/:id", authMiddleware, requireRole("admin"), async (req, res) => {
  const { nama, role, password } = req.body;
  if (role && !ROLES.includes(role)) return res.status(400).json({ error: "Role tidak valid." });
  try {
    if (password) {
      if (password.length < 6) return res.status(400).json({ error: "Password minimal 6 karakter." });
      const hash = await bcrypt.hash(password, 10);
      await pool.query("UPDATE users SET nama=$1, role=$2, password_hash=$3 WHERE id=$4", [
        nama, role, hash, req.params.id,
      ]);
    } else {
      await pool.query("UPDATE users SET nama=$1, role=$2 WHERE id=$3", [nama, role, req.params.id]);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Gagal memperbarui user." });
  }
});

app.delete("/api/users/:id", authMiddleware, requireRole("admin"), async (req, res) => {
  if (Number(req.params.id) === req.user.id) {
    return res.status(400).json({ error: "Tidak bisa menghapus akun Anda sendiri." });
  }
  await pool.query("DELETE FROM users WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

// ================= ITEMS =================
app.get("/api/items", authMiddleware, async (req, res) => {
  const { rows } = await pool.query(`
    SELECT i.*, COALESCE(SUM(b.qty_sisa),0) AS sisa, COALESCE(SUM(b.qty_sisa*b.harga),0) AS nilai
    FROM items i LEFT JOIN batches b ON b.item_id = i.id
    GROUP BY i.id ORDER BY i.nama
  `);
  res.json(rows);
});

app.post("/api/items", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { kode, nama, kategori, satuan } = req.body;
  if (!kode || !nama || !kategori || !satuan) {
    return res.status(400).json({ error: "Semua field wajib diisi." });
  }
  if (!["Mesin", "Sparepart"].includes(kategori)) {
    return res.status(400).json({ error: "Kategori harus Mesin atau Sparepart." });
  }
  try {
    const { rows } = await pool.query(
      "INSERT INTO items (kode, nama, kategori, satuan) VALUES ($1,$2,$3,$4) RETURNING *",
      [kode, nama, kategori, satuan]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "Kode barang sudah dipakai." });
    console.error(e);
    res.status(500).json({ error: "Gagal menambah barang." });
  }
});

app.delete("/api/items/:id", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { rows } = await pool.query(
    "SELECT COALESCE(SUM(qty_sisa),0) AS sisa FROM batches WHERE item_id=$1",
    [req.params.id]
  );
  if (Number(rows[0].sisa) > 0) {
    return res.status(400).json({ error: "Barang masih memiliki stok, tidak bisa dihapus." });
  }
  await pool.query("DELETE FROM items WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

// ================= BATCHES (Barang Masuk) =================
app.get("/api/batches", authMiddleware, async (req, res) => {
  const { itemId } = req.query;
  const q = itemId
    ? await pool.query("SELECT * FROM batches WHERE item_id=$1 ORDER BY tanggal, id", [itemId])
    : await pool.query("SELECT * FROM batches ORDER BY tanggal DESC, id DESC");
  res.json(q.rows);
});

app.post("/api/batches", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { itemId, tanggal, qtyMasuk, harga, supplier, noPO } = req.body;
  if (!itemId || !tanggal || !qtyMasuk || harga == null) {
    return res.status(400).json({ error: "Field wajib belum lengkap." });
  }
  if (Number(qtyMasuk) <= 0) return res.status(400).json({ error: "Qty masuk harus lebih dari 0." });
  try {
    const { rows } = await pool.query(
      `INSERT INTO batches (item_id, tanggal, qty_masuk, qty_sisa, harga, supplier, no_po, created_by)
       VALUES ($1,$2,$3,$3,$4,$5,$6,$7) RETURNING *`,
      [itemId, tanggal, qtyMasuk, harga, supplier || null, noPO || null, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Gagal mencatat barang masuk." });
  }
});

// ================= SALES ORDER =================
// Alur status: draft -> confirmed -> (partial) -> fulfilled, atau dibatalkan (cancelled)

app.get("/api/sales-orders", authMiddleware, async (req, res) => {
  const { status } = req.query;
  const q = status
    ? await pool.query(
        `SELECT so.*, COALESCE(SUM(soi.qty),0) AS total_qty, COALESCE(SUM(soi.qty_terkirim),0) AS total_terkirim
         FROM sales_orders so LEFT JOIN sales_order_items soi ON soi.so_id = so.id
         WHERE so.status=$1 GROUP BY so.id ORDER BY so.id DESC`,
        [status]
      )
    : await pool.query(
        `SELECT so.*, COALESCE(SUM(soi.qty),0) AS total_qty, COALESCE(SUM(soi.qty_terkirim),0) AS total_terkirim
         FROM sales_orders so LEFT JOIN sales_order_items soi ON soi.so_id = so.id
         GROUP BY so.id ORDER BY so.id DESC`
      );
  res.json(q.rows);
});

app.get("/api/sales-orders/:id", authMiddleware, async (req, res) => {
  const soRes = await pool.query("SELECT * FROM sales_orders WHERE id=$1", [req.params.id]);
  if (!soRes.rows[0]) return res.status(404).json({ error: "Sales Order tidak ditemukan." });

  const itemsRes = await pool.query(
    `SELECT soi.id, soi.item_id, soi.qty, soi.harga_jual, soi.qty_terkirim,
            (soi.qty - soi.qty_terkirim) AS sisa,
            it.kode, it.nama, it.satuan
     FROM sales_order_items soi JOIN items it ON it.id = soi.item_id
     WHERE soi.so_id=$1 ORDER BY soi.id`,
    [req.params.id]
  );

  const shipRes = await pool.query(
    "SELECT id, no_sj, tanggal, created_at FROM shipments WHERE so_id=$1 ORDER BY id",
    [req.params.id]
  );

  res.json({ ...soRes.rows[0], items: itemsRes.rows, shipments: shipRes.rows });
});

app.post("/api/sales-orders", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { tanggal, customer, alamat, catatan, items } = req.body;
  if (!tanggal || !customer || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Tanggal, customer, dan minimal satu barang wajib diisi." });
  }
  for (const line of items) {
    if (!line.itemId || !line.qty || Number(line.qty) <= 0) {
      return res.status(400).json({ error: "Setiap baris barang wajib punya itemId dan qty > 0." });
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const countRes = await client.query("SELECT COUNT(*) FROM sales_orders");
    const seq = String(Number(countRes.rows[0].count) + 1).padStart(3, "0");
    const noSO = `SO/${String(tanggal).replaceAll("-", "")}/${seq}`;

    const soRes = await client.query(
      `INSERT INTO sales_orders (no_so, tanggal, customer, alamat, catatan, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [noSO, tanggal, customer, alamat || null, catatan || null, req.user.id]
    );
    const soId = soRes.rows[0].id;

    for (const line of items) {
      await client.query(
        `INSERT INTO sales_order_items (so_id, item_id, qty, harga_jual) VALUES ($1,$2,$3,$4)`,
        [soId, line.itemId, line.qty, line.hargaJual || 0]
      );
    }

    await client.query("COMMIT");
    res.status(201).json({ id: soId, noSO });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error(e);
    res.status(500).json({ error: "Gagal membuat Sales Order." });
  } finally {
    client.release();
  }
});

app.put("/api/sales-orders/:id/confirm", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM sales_orders WHERE id=$1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Sales Order tidak ditemukan." });
  if (rows[0].status !== "draft") {
    return res.status(400).json({ error: "Hanya SO berstatus draft yang bisa dikonfirmasi." });
  }
  await pool.query("UPDATE sales_orders SET status='confirmed' WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

app.put("/api/sales-orders/:id/cancel", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM sales_orders WHERE id=$1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Sales Order tidak ditemukan." });
  if (!["draft", "confirmed"].includes(rows[0].status)) {
    return res.status(400).json({ error: "SO ini sudah ada pengiriman / sudah selesai, tidak bisa dibatalkan." });
  }
  const shipCheck = await pool.query("SELECT COUNT(*) FROM shipments WHERE so_id=$1", [req.params.id]);
  if (Number(shipCheck.rows[0].count) > 0) {
    return res.status(400).json({ error: "SO ini sudah punya Surat Jalan, tidak bisa dibatalkan." });
  }
  await pool.query("UPDATE sales_orders SET status='cancelled' WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

// ================= SHIPMENTS (Barang Keluar, FIFO transactional) =================
app.post("/api/shipments", authMiddleware, requireRole("admin", "gudang"), async (req, res) => {
  const { tanggal, customer, alamat, noPolisi, sopir, catatan, items, soId } = req.body;
  if (!tanggal || !customer || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Tanggal, customer, dan minimal satu barang wajib diisi." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Kalau dibuat dari Sales Order, kunci & validasi SO-nya dulu
    let soItemsById = null;
    if (soId) {
      const soRes = await client.query("SELECT * FROM sales_orders WHERE id=$1 FOR UPDATE", [soId]);
      if (!soRes.rows[0]) throw Object.assign(new Error("SO_NOT_FOUND"), {});
      if (!["confirmed", "partial"].includes(soRes.rows[0].status)) {
        throw Object.assign(new Error("SO_STATUS_INVALID"), { status: soRes.rows[0].status });
      }
      const soItemsRes = await client.query(
        "SELECT * FROM sales_order_items WHERE so_id=$1 FOR UPDATE",
        [soId]
      );
      soItemsById = new Map(soItemsRes.rows.map((r) => [r.id, r]));
    }

    const countRes = await client.query("SELECT COUNT(*) FROM shipments");
    const seq = String(Number(countRes.rows[0].count) + 1).padStart(3, "0");
    const noSJ = `SJ/${String(tanggal).replaceAll("-", "")}/${seq}`;

    const shipRes = await client.query(
      `INSERT INTO shipments (no_sj, tanggal, customer, alamat, no_polisi, sopir, catatan, created_by, so_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [noSJ, tanggal, customer, alamat || null, noPolisi || null, sopir || null, catatan || null, req.user.id, soId || null]
    );
    const shipmentId = shipRes.rows[0].id;

    for (const line of items) {
      const { itemId, qty, soItemId } = line;
      if (!itemId || !qty || Number(qty) <= 0) throw Object.assign(new Error("LINE_INVALID"), {});

      // Kalau terkait SO, pastikan baris ini memang bagian dari SO & sisa qty-nya cukup
      let soItem = null;
      if (soItemsById) {
        soItem = soItemId ? soItemsById.get(Number(soItemId)) : null;
        if (!soItem) {
          throw Object.assign(new Error("SO_ITEM_NOT_FOUND"), { itemId });
        }
        if (Number(soItem.item_id) !== Number(itemId)) {
          throw Object.assign(new Error("SO_ITEM_MISMATCH"), { itemId });
        }
        const sisaSO = Number(soItem.qty) - Number(soItem.qty_terkirim);
        if (Number(qty) > sisaSO) {
          throw Object.assign(new Error("SO_QTY_EXCEEDS"), { itemId, sisaSO });
        }
      }

      const batchRes = await client.query(
        `SELECT * FROM batches WHERE item_id=$1 AND qty_sisa>0 ORDER BY tanggal ASC, id ASC FOR UPDATE`,
        [itemId]
      );

      const siRes = await client.query(
        `INSERT INTO shipment_items (shipment_id, item_id, qty, so_item_id) VALUES ($1,$2,$3,$4) RETURNING id`,
        [shipmentId, itemId, qty, soItem ? soItem.id : null]
      );
      const shipmentItemId = siRes.rows[0].id;

      let remaining = Number(qty);
      for (const b of batchRes.rows) {
        if (remaining <= 0) break;
        const take = Math.min(Number(b.qty_sisa), remaining);
        await client.query("UPDATE batches SET qty_sisa = qty_sisa - $1 WHERE id=$2", [take, b.id]);
        await client.query(
          `INSERT INTO shipment_batch_detail (shipment_item_id, batch_id, qty, harga) VALUES ($1,$2,$3,$4)`,
          [shipmentItemId, b.id, take, b.harga]
        );
        remaining -= take;
      }
      if (remaining > 0) {
        throw Object.assign(new Error("STOK_KURANG"), { itemId, kurang: remaining });
      }

      if (soItem) {
        await client.query(
          "UPDATE sales_order_items SET qty_terkirim = qty_terkirim + $1 WHERE id=$2",
          [qty, soItem.id]
        );
      }
    }

    // Update status SO: fulfilled kalau semua baris terkirim penuh, kalau tidak jadi partial
    if (soId) {
      const check = await client.query(
        "SELECT COALESCE(SUM(qty),0) AS total_qty, COALESCE(SUM(qty_terkirim),0) AS total_terkirim FROM sales_order_items WHERE so_id=$1",
        [soId]
      );
      const { total_qty, total_terkirim } = check.rows[0];
      const newStatus = Number(total_terkirim) >= Number(total_qty) ? "fulfilled" : "partial";
      await client.query("UPDATE sales_orders SET status=$1 WHERE id=$2", [newStatus, soId]);
    }

    await client.query("COMMIT");
    res.status(201).json({ id: shipmentId, noSJ });
  } catch (e) {
    await client.query("ROLLBACK");
    if (e.message === "STOK_KURANG") {
      const itemRes = await pool.query("SELECT nama FROM items WHERE id=$1", [e.itemId]);
      return res
        .status(400)
        .json({ error: `Stok "${itemRes.rows[0]?.nama || "barang"}" tidak cukup (kurang ${e.kurang}).` });
    }
    if (e.message === "SO_NOT_FOUND") return res.status(404).json({ error: "Sales Order tidak ditemukan." });
    if (e.message === "SO_STATUS_INVALID")
      return res.status(400).json({ error: `Sales Order berstatus "${e.status}", tidak bisa dikirim.` });
    if (e.message === "SO_ITEM_NOT_FOUND")
      return res.status(400).json({ error: "Baris barang tidak cocok dengan Sales Order." });
    if (e.message === "SO_ITEM_MISMATCH")
      return res.status(400).json({ error: "Barang tidak sesuai dengan baris Sales Order yang dipilih." });
    if (e.message === "SO_QTY_EXCEEDS")
      return res
        .status(400)
        .json({ error: `Qty melebihi sisa pesanan di Sales Order (sisa ${e.sisaSO}).` });
    console.error(e);
    res.status(500).json({ error: "Gagal membuat surat jalan." });
  } finally {
    client.release();
  }
});

app.get("/api/shipments", authMiddleware, async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM shipments ORDER BY id DESC");
  res.json(rows);
});

app.get("/api/shipments/:id", authMiddleware, async (req, res) => {
  const shipRes = await pool.query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
  if (!shipRes.rows[0]) return res.status(404).json({ error: "Surat jalan tidak ditemukan." });
  const itemsRes = await pool.query(
    `SELECT si.id, si.item_id, si.qty, it.kode, it.nama, it.satuan
     FROM shipment_items si JOIN items it ON it.id = si.item_id
     WHERE si.shipment_id=$1 ORDER BY si.id`,
    [req.params.id]
  );
  res.json({ ...shipRes.rows[0], items: itemsRes.rows });
});

// ================= STOCK SUMMARY (Dashboard & Kartu Stok) =================
app.get("/api/stock-summary", authMiddleware, async (req, res) => {
  const { rows } = await pool.query(`
    SELECT i.id, i.kode, i.nama, i.kategori, i.satuan,
      COALESCE(SUM(b.qty_sisa),0) AS sisa,
      COALESCE(SUM(b.qty_sisa * b.harga),0) AS nilai
    FROM items i LEFT JOIN batches b ON b.item_id = i.id
    GROUP BY i.id ORDER BY i.nama
  `);
  res.json(rows);
});

app.get("/api/health", (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`Warehouse API berjalan di port ${port}`));
