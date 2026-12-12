# Panduan Deploy SkripsiFormat ke Vercel + Akun Multi-User (Supabase)

Panduan singkat 5 menit untuk men-deploy **SkripsiFormat UPI 2024** ke **Vercel** (gratis) dengan akun masing-masing menggunakan **Supabase Auth + PostgreSQL** (gratis), sekaligus memindahkan progress skripsi Anda saat ini ke akun Anda.

---

## Langkah 1: Backup Progress Lokal Anda Sekarang (PENTING!)
Karena browser memisahkan penyimpanan lokal (`IndexedDB`) antara `http://127.0.0.1:8765` dan domain baru `https://nama-web.vercel.app`:
1. Buka **http://127.0.0.1:8765** di browser Anda sekarang.
2. Klik tombol **"Backup Semua Draft (.json)"** di kanan atas Dashboard (atau ikon download pada draft skripsi Anda).
3. Simpan file `.json` tersebut di laptop Anda.

---

## Langkah 2: Setup Akun & Database Gratis di Supabase (2 Menit)
1. Buka **https://supabase.com** → login (bisa pakai GitHub) → klik **New Project** → beri nama `skripsi-format`.
2. Setelah proyek siap, buka menu **SQL Editor** → klik **New query** → copy-paste seluruh isi file `supabase_schema.sql` → klik **Run**.
3. *(Opsional agar daftar langsung masuk tanpa konfirmasi email)*: Buka **Authentication → Providers → Email** → matikan **Confirm email** → klik **Save**.
4. Ambil kunci proyek di **Project Settings → API**:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **anon public key** (`eyJhbGci...`)

---

## Langkah 3: Deploy ke Vercel (2 Menit)
1. Push folder `skripsi-format` ke repositori **GitHub** Anda (atau pakai Vercel CLI).
2. Buka **https://vercel.com** → **Add New → Project** → pilih repo GitHub `skripsi-format`.
3. Pada bagian **Environment Variables**, tambahkan 2 variabel dari Supabase:
   - `SUPABASE_URL` = *(Project URL Anda)*
   - `SUPABASE_ANON_KEY` = *(anon public key Anda)*
4. Klik **Deploy**! Dalam ~30 detik website Anda sudah online di `https://skripsi-format-xxx.vercel.app` (lengkap dengan export `.docx` & DOI lookup via Python Serverless Functions!).

*(Untuk mengetes fitur akun di lokal `http://127.0.0.1:8765`, cukup buat file `.env` di folder proyek berisi `SUPABASE_URL=...` dan `SUPABASE_ANON_KEY=...` lalu restart server).*

---

## Langkah 4: Pindahkan Progress Skripsi Anda ke Akun Cloud Anda
1. Buka website baru Anda di Vercel (`https://skripsi-format-xxx.vercel.app`).
2. Klik **Masuk / Daftar** → buat akun baru dengan email & password Anda.
3. Setelah login, klik tombol **"Import Backup (.json)"** di Dashboard → pilih file `.json` dari Langkah 1.
4. Draft skripsi Anda langsung **tersimpan otomatis ke akun Cloud Anda** (terlindungi Row Level Security—hanya Anda yang bisa membuka/mengedit) dan bisa diakses dari laptop/HP mana saja!
