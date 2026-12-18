# Bahan forensik log tiga sumber — Contextmaxxing Document Intelligence

Disiapkan 18 Des 2026. Ini bahan, bukan aplikasi. Deadline kompetisi
19 Des 2026 14.59 WIB.

## Sumber data (resmi)

Loghub (github.com/logpai/loghub), unduhan raw dari Zenodo record 8196385,
persis tautan di README resmi repo:

- https://zenodo.org/records/8196385/files/SSH.tar.gz?download=1
- https://zenodo.org/records/8196385/files/Apache.tar.gz?download=1
- https://zenodo.org/records/8196385/files/Linux.tar.gz?download=1

Hasil unduhan nyata di `raw/` (sha256 arsip di bawah):

| File | Baris (wc -l) | Byte | Rentang |
|---|---|---|---|
| SSH.log | 655.146 | 73.417.506 | 10 Des – 7 Jan (28,4 hari) |
| Apache.log | 56.481 | 5.135.876 | 9 Jun 2005 – 28 Feb 2006 (263,9 hari) |
| Linux.log | 25.567 | 2.349.686 | 9 Jun – 28 Feb (263,9 hari) |
| Total | 737.194 | 80.903.068 | |

Angka baris cocok dengan tabel resmi Loghub. Catatan: baris terakhir
SSH.log dan Apache.log tidak diakhiri newline, jadi hitungan split
baris di Python lebih satu dari wc -l. SSH.log juga mengandung byte
non-UTF8; dibaca dengan errors='replace'.

sha256: SSH.tar.gz 296610a35773f58b7c295e5407fc5ccdf48beb3c544fc14a6309addf904a2712;
Apache.tar.gz f2cb5014453c8a0f71596838e1639a2131ff6d360839ad280409f621a6cac452;
Linux.tar.gz 7e1f820d8d45ae086032e515d9ce8d079a102a9b37dcff5b41a8e60b1f857820.

Penting: tiga log ini dari sistem dan periode berbeda (OpenSSH dari lab,
Apache/Linux dari sistem lain). Korpus TIDAK mengklaim satu server;
benang penghubungnya sintetis, lihat GROUND-TRUTH.md.

## Pemadatan (skrip: padatkan.py, threshold 8)

Mentah 80,9 MB ≈ 20 juta token, jauh di atas konteks Savant 4 juta.
Metode, dinyatakan terbuka dan bisa diulang:

- Baris dikelompokkan per (jam, pola ternormalisasi, IP, username).
  Pola menormalisasi timestamp, IP, PID, angka, username, hostname.
- Kelompok ≥ 8 baris dalam satu jam → satu baris ringkasan:
  `[AGG xN | timestamp-pertama .. timestamp-terakhir] <satu baris asli utuh>`.
  Jumlah asli tercatat di xN, tidak ada baris dibuang diam-diam.
- Kelompok < 8 baris dipertahankan verbatim semua.
- Urutan keluaran = kemunculan pertama kelompok.

Hasil:

| File | Baris padat | Byte | Kelompok AGG | Baris asli terwakili AGG |
|---|---|---|---|---|
| SSH.compact.log | 56.805 | 5.947.774* | 3.925 | 602.267 |
| Apache.compact.log | 14.229 | 1.501.662* | 1.993 | 44.246 |
| Linux.compact.log | 9.056 | 822.185* | 815 | 17.326 |

*byte setelah penanaman benang serangan (lihat bawah); sebelum tanam
SSH 5.946.306 char, Apache 1.501.221, Linux 821.141.

## Benang serangan sintetis (skrip: tanam.py)

25 baris ditanam kronologis ke korpus padat (SSH 15, Apache 4, Linux 6),
IP penyerang 45.155.204.117 dan user backupsvc, keduanya terverifikasi
0 kemunculan di log asli. Tahap: probing low-and-slow 11–27 Des →
login berhasil 28 Des 03:17 → probe Apache 29 Des → user UID 0 + cron
30 Des → login backdoor 31 Des. Detail lengkap + baris bukti persis di
`GROUND-TRUTH.md` (file terpisah, jangan ikut ke korpus/model).

## Korpus final dan bukti token

`corpus/korpus-final.txt`: tiga log padat + benang serangan, dengan
header penjelas format AGG. 80.129 baris, 8.272.199 byte,
sha256 b710c0aff6393d1f81a128ec6a6e4771569707f4f2a560e55126930209fd00cd.

Hitungan token nyata dengan tiktoken (dipasang lokal di .pylib):

- cl100k_base: **3.200.437 token**
- o200k_base: **3.209.393 token**

Tokenizer Savant tidak publik; dua tokenizer BPE umum sepakat di
3,20–3,21 juta, jadi korpus menyisakan ±0,8 juta token ruang untuk
pertanyaan dan jawaban dalam konteks 4 juta. Rasio log ≈ 2,6 char/token,
jauh lebih boros dari teks biasa — angka char/4 akan menyesatkan.

## File

- `raw/` arsip + log mentah resmi
- `corpus/korpus-final.txt` korpus siap kirim satu request
- `corpus/*.compact.log` per sumber (sudah termasuk benang serangan)
- `padatkan.py`, `tanam.py`, `analyze.py` skrip yang bisa diulang
- `GROUND-TRUTH.md` kunci jawaban (rahasia dari model)
- `PERTANYAAN.md` pertanyaan tetap + rencana pembanding konteks kecil

## Risiko/catatan

- Tokenizer Savant bisa berbeda ±beberapa persen; margin 0,8 juta cukup.
- Baris AGG menghilangkan timestamp individual baris berulang; pertanyaan
  yang butuh detik persis serangan scanner tidak bisa dijawab, tapi
  benang serangan utama semua verbatim.
- IP/user tanam realistis tapi fiktif; nyatakan sintetis di README repo.
- Lisensi Loghub: bebas riset/akademik, sitasi paper Loghub (ISSRE 2023).
  Jangan commit log mentah 71 MB ke repo; commit skrip + tautan unduhan.
