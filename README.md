# Mr.RezAiv3

Web asisten AI bergaya Claude: satu antarmuka untuk **Claude, ChatGPT, dan Gemini**, dengan **skill kustom (SKILL.md)**, **analisis data** (CSV/Excel/JSON), dan **analisis video**.

Tanpa dependensi npm. Cukup Node.js 18+ (diuji di Node 22).

## Menjalankan (3 langkah)

```bash
cp .env.example .env      # Windows: copy .env.example .env
# edit .env: isi minimal satu API key dan ACCESS_CODE
node server.js            # buka http://localhost:3000
```

Dapatkan API key di: Claude `console.anthropic.com`, ChatGPT `platform.openai.com`, Gemini `aistudio.google.com`.
Key hanya disimpan di server (`.env`) dan tidak pernah dikirim ke browser.

## Fitur

- **Multi-model**: ganti Claude / ChatGPT / Gemini dari pemilih model, bahkan di tengah obrolan. Balasan mengalir (streaming).
- **Skill SKILL.md**: menu *Skill* untuk menulis, mengunggah, mengubah, mengaktifkan, dan mengunduh skill. Format:
  ```
  ---
  name: analis-data
  description: Dipakai saat pengguna melampirkan tabel...
  ---
  Instruksi skill di sini...
  ```
  Skill yang aktif (chip kuning di atas kotak pesan) dikirim ke model bersama setiap pesan. Contoh ada di folder `contoh-skill/`.
- **Analisis data**: lampirkan CSV/TSV/Excel/JSON. Peramban menghitung profil lengkap tiap kolom dari SEMUA baris (jumlah, kosong, min/maks/rata-rata/median, nilai terbanyak) dan mengirimnya beserta ±50 baris contoh.
- **Analisis video**: video dipecah jadi 4-16 frame di browser (atur di Pengaturan), lalu dikirim sebagai gambar.
- Lampiran gambar (juga lewat tempel/seret), file teks/kode, instruksi kustom, tema terang/gelap/otomatis, responsif di HP.

## Batasan (jujur)

- **Video**: model hanya melihat frame pada detik tertentu. **Audio dan gerakan di antara frame tidak dianalisis.**
- **Data**: model tidak menjalankan kode. Angka akurat hanya yang ada di tabel profil; pertanyaan yang butuh seluruh baris di luar profil tidak bisa dijawab pasti. Format angka `1.234,56` dibaca sebagai angka, tetapi `1.234` dianggap desimal.
- **Excel (.xlsx/.xls)** memuat pembaca SheetJS dari cdnjs, jadi butuh internet di browser. Hanya sheet pertama yang dibaca. CSV/JSON tidak butuh internet.
- **Riwayat dan skill disimpan di browser** (localStorage), bukan di server, jadi tidak ikut pindah perangkat. Gambar/frame tidak disimpan; setelah reload, model hanya diberi catatan bahwa lampiran itu tidak lagi tersedia.
- PDF/Word/audio belum didukung. Tidak ada login Google (tidak diminta); perlindungan memakai `ACCESS_CODE`. Bisa ditambahkan bila perlu.
- Nama model default dicek ke dokumentasi resmi pada 30 Nov 2026. Bila ada yang berubah, ganti lewat `*_MODELS` di `.env` tanpa menyentuh kode.

## Deploy

Server ini proses Node yang hidup terus dengan streaming, jadi cocok di **Render, Railway, Fly.io, VPS**, atau Docker (`docker build -t mr-rezaiv3 . && docker run -p 3000:3000 --env-file .env mr-rezaiv3`). Vercel/Netlify serverless **tidak cocok** tanpa penyesuaian.

Sebelum dipublikasikan: isi `ACCESS_CODE`, set `TRUST_PROXY=1` bila di belakang proxy, dan pakai HTTPS (cookie otomatis `Secure` bila proxy mengirim `X-Forwarded-Proto: https`).

## Tes

```bash
npm test                 # unit (markdown aman, parser skill, CSV/profil) + integrasi server dengan API tiruan
python3 test/e2e.py      # UI di Chromium (butuh playwright; berkas uji di /tmp/e2e, lihat skrip)
```
