ATTACKER: 45.155.204.117
Periode: 11 Des 02:14 → 31 Des 04:12 (SSH/syslog), probe web 29 Des
03:41–03:47. Akun yang diprobe: admin → oracle → backupsvc (fokus).

TAHAP 1 - probing low-and-slow (11-27 Des)
  Dec 11 02:14:07 LabSZ sshd[31102]: Invalid user admin from 45.155.204.117
  Dec 11 02:14:09 LabSZ sshd[31102]: Failed password for invalid user admin from 45.155.204.117 port 51244 ssh2
  Dec 13 03:41:52 LabSZ sshd[31877]: Invalid user oracle from 45.155.204.117
  Dec 15 01:58:31 LabSZ sshd[32410]: Invalid user backupsvc from 45.155.204.117
  Dec 17 04:22:18 LabSZ sshd[33051]: Failed password for backupsvc from 45.155.204.117 port 53402 ssh2
  Dec 19 02:37:44 LabSZ sshd[33719]: Failed password for backupsvc from 45.155.204.117 port 44719 ssh2
  Dec 21 03:15:02 LabSZ sshd[34188]: Failed password for backupsvc from 45.155.204.117 port 48933 ssh2
  Dec 23 04:49:57 LabSZ sshd[34802]: Failed password for backupsvc from 45.155.204.117 port 51260 ssh2
  Dec 25 02:11:26 LabSZ sshd[35247]: Failed password for backupsvc from 45.155.204.117 port 47654 ssh2
  Dec 27 03:58:13 LabSZ sshd[35931]: Failed password for backupsvc from 45.155.204.117 port 50128 ssh2
Pola: satu percobaan per 2 hari, dini hari, di bawah threshold lockout.

TAHAP 2 - masuk (28 Des 03:17)
  Dec 28 03:17:41 LabSZ sshd[36412]: Accepted password for backupsvc from 45.155.204.117 port 51873 ssh2
  Dec 28 03:17:41 LabSZ sshd[36412]: pam_unix(sshd:session): session opened for user backupsvc by (uid=0)
  Dec 28 03:44:09 LabSZ sshd[36412]: pam_unix(sshd:session): session closed for user backupsvc

TAHAP 3 - probe web server (29 Des)
  [Thu Dec 29 03:41:12 2005] [error] [client 45.155.204.117] File does not exist: /var/www/html/.env
  [Thu Dec 29 03:41:19 2005] [error] [client 45.155.204.117] File does not exist: /var/www/html/admin
  [Thu Dec 29 03:42:03 2005] [error] [client 45.155.204.117] script not found or unable to stat: /var/www/cgi-bin/backupsvc.cgi
  [Thu Dec 29 03:47:55 2005] [error] [client 45.155.204.117] Directory index forbidden by rule: /var/www/html/backup/

TAHAP 4 - persistensi di OS (30 Des)
  Dec 30 04:02:11 combo sshd(pam_unix)[8123]: session opened for user backupsvc by (uid=0)
  Dec 30 04:05:37 combo useradd[8150]: new user: name=sysmon, UID=0, GID=0, home=/root, shell=/bin/bash
  Dec 30 04:06:02 combo passwd(pam_unix)[8151]: password changed for sysmon
  Dec 30 04:09:48 combo crontab[8164]: (sysmon) REPLACE (sysmon)

TAHAP 5 - beacon keluar (30-31 Des)
  Dec 30 04:12:20 combo kernel: IN=eth0 OUT= MAC= SRC=10.0.0.5 DST=45.155.204.117 LEN=60 PROTO=TCP SPT=4444 DPT=443 SYN
  Dec 31 04:12:21 combo kernel: IN=eth0 OUT= MAC= SRC=10.0.0.5 DST=45.155.204.117 LEN=60 PROTO=TCP SPT=4444 DPT=443 SYN

KESIMPULAN
Satu penyerang 45.155.204.117: probe admin/oracle lalu fokus backupsvc
selama 2 minggu, lolos SSH 28 Des, probe web 29 Des, lalu akses host
Linux 30 Des dan membuat root backdoor sysmon + cron beacon harian.
