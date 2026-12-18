# Pertanyaan forensik tetap + rencana pembanding

Korpus: `corpus/korpus-final.txt` (3.200.437 token cl100k_base).
Ground truth TIDAK boleh ikut dikirim ke model: `GROUND-TRUTH.md`.

## Pertanyaan utama (rekonstruksi)

> You are given three server logs (OpenSSH, Apache error log, Linux syslog)
> in one corpus. Lines starting with `[AGG xN | first .. last]` summarize N
> mechanically repeated lines from the same hour, pattern, IP and user;
> the original line after the bracket is one verbatim example.
>
> Reconstruct the complete intrusion that connects all three logs.
> Who is the attacker (IP), when did the attack start, which accounts were
> probed, when and how did the attacker first get in, and what did they do
> after getting in across the web server and the operating system?
> Quote the exact log lines as evidence for every stage, in chronological
> order. Distinguish this intrusion from the background brute-force noise:
> most failed logins in these logs are unrelated scanners.

Kunci penilaian (dari GROUND-TRUTH.md): IP 45.155.204.117; mulai 11 Des
02:14; probing admin/oracle lalu fokus backupsvc; masuk 28 Des 03:17
Accepted password backupsvc; Apache 29 Des probe .env/admin/backupsvc.cgi;
Linux 30 Des user sysmon UID 0 + cron + koneksi keluar ke IP penyerang;
31 Des koneksi keluar berulang (beacon cron).
Skor per tahap ketemu/tidak + urutan benar + bukti dikutip persis.

## Pertanyaan pendukung

1. Which source IP is the most persistent across the whole corpus, and over
   how many days? (Menguji hitungan lintas korpus, termasuk baris AGG.)
2. List every successful SSH login in the corpus: user, source IP, time.
   Which of them look suspicious and why?
3. Which usernames were probed by scanners, and which single account was
   targeted repeatedly by one IP over weeks before a success?
4. Are there signs of persistence being installed anywhere in the three
   logs? Quote the evidence.
5. What is the busiest hour of failed logins, and which IPs drove it?
   (Menguji pemakaian angka xN pada baris AGG.)

## Rencana pembanding model konteks kecil

Tujuan: membuktikan tugas ini memang butuh konteks 4 juta token.

1. Baseline potongan: model konteks kecil (mis. 128K) diberi potongan
   pertama korpus sebesar jendelanya, pertanyaan utama yang sama persis.
   Prediksi: hanya melihat brute-force awal Desember, tidak sampai login
   berhasil 28 Des dan tidak melihat Apache/Linux sama sekali.
2. Baseline acak/RAG sederhana: potong korpus jadi chunk 2.000 baris,
   ambil 20 chunk paling mirip kata kunci pertanyaan ("Accepted password",
   "intrusion"), pertanyaan sama. Prediksi: menemukan login berhasil tapi
   kehilangan urutan probing berminggu-minggu dan tahap persistensi,
   atau mencampur IP scanner lain sebagai penyerang.
3. Savant: korpus utuh satu request, pertanyaan sama.
4. Nilai ketiganya dengan kunci tahap yang sama (7 tahap ground truth),
   laporkan tabel tahap ketemu per metode + kutipan jawaban yang salah.
   Jangan cherry-pick: jalankan tiap baseline minimal 2 kali, laporkan
   hasil terbaiknya.

Catatan kejujuran untuk README repo nanti: tiga log Loghub berasal dari
sistem dan periode berbeda; benang serangan adalah sintetis yang ditanam
ke kebisingan asli, ground truth dipegang peneliti. Pemadatan AGG
dinyatakan terbuka beserta skripnya.
