import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { pool } from "./db.js";

dotenv.config();

async function seed() {
  const hash = await bcrypt.hash("admin123", 10);
  await pool.query(
    `INSERT INTO users (username, password_hash, nama, role)
     VALUES ($1,$2,$3,'admin')
     ON CONFLICT (username) DO NOTHING`,
    ["admin", hash, "Administrator"]
  );

  const items = [
    ["YMH-15PK", "Mesin Tempel Yamaha 15 PK", "Mesin", "Unit"],
    ["SUZ-40PK", "Mesin Tempel Suzuki 40 PK", "Mesin", "Unit"],
    ["SP-PIS-01", "Piston Kit Yamaha 15PK", "Sparepart", "Set"],
    ["SP-IMP-01", "Impeller Water Pump", "Sparepart", "Pcs"],
    ["SP-OIL-01", "Gear Oil 90 1L", "Sparepart", "Botol"],
  ];
  for (const [kode, nama, kategori, satuan] of items) {
    await pool.query(
      `INSERT INTO items (kode, nama, kategori, satuan) VALUES ($1,$2,$3,$4)
       ON CONFLICT (kode) DO NOTHING`,
      [kode, nama, kategori, satuan]
    );
  }

  console.log("Seed selesai.");
  console.log("Login pertama -> username: admin | password: admin123");
  console.log("PENTING: segera ganti password admin setelah login pertama kali.");
  process.exit(0);
}

seed().catch((e) => {
  console.error("Seed gagal:", e);
  process.exit(1);
});
