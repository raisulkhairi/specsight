# Desain: panel terminal di Specsight desktop

Tanggal: 7 Desember 2026. Status: disetujui.

## Tujuan

Di app desktop, pengguna bisa login dan menjalankan Claude Code tanpa pindah jendela. Agent membaca dan mengedit file `.specsight/` (flowchart, ERD, dokumen, dan lain-lain), dan hasilnya langsung terlihat di editor di sebelahnya.

Agent sudah bisa mengelola editor lewat file dan skill `specsight`, dan app sudah memuat ulang tampilan saat file berubah. Fitur ini hanya menambahkan terminalnya.

## Cakupan

**Termasuk**
- Panel terminal di sisi kanan jendela: bisa diubah lebarnya, disembunyikan, dan dibuka lagi.
- Satu sesi per jendela, memakai shell pengguna (`$SHELL`, sebagai login shell) di folder project (induk `.specsight/`).
- Tombol "Jalankan Claude" yang mengetik `claude` di shell.
- Link http(s) di terminal bisa diklik dan dibuka di browser sistem (dipakai saat login).
- Linux, termasuk paket AppImage dan deb.

**Tidak termasuk**
- Versi browser (tidak berubah sama sekali).
- Banyak tab atau split terminal.
- Sesi yang tetap hidup setelah jendela ditutup.
- Panel chat buatan sendiri.
- Menjalankan Claude otomatis, atau dengan flag yang melewati konfirmasi izin.
- Memasang Claude Code atau skill `specsight`.
- Pengujian macOS dan Windows.

**Dianggap gagal bila** isi file di `.specsight/` bisa menjalankan perintah, atau shortcut shell biasa (Ctrl+C, Ctrl+W, Ctrl+R) malah memicu menu app.

## Pendekatan

| | Pendekatan | Catatan |
|---|---|---|
| **A (dipilih pengguna)** | Terminal sungguhan: `xterm.js` + `node-pty` | Claude Code berjalan apa adanya |
| B | Panel chat dengan Claude Agent SDK | Jauh lebih besar, dan tidak memakai login akun seperti Claude Code |
| C | Buka terminal sistem | Tidak berada di dalam app |

### Di mana panelnya hidup (usulan saya)

**Tampilan terpisah milik app desktop** (`WebContentsView` kedua dengan halaman lokal sendiri), bukan komponen di dalam UI React.

- UI editor tidak diberi akses apa pun ke terminal (tanpa preload). Celah saat merender dokumen tidak bisa menjalankan perintah.
- Tetap berfungsi saat jendela memakai server milik skill, yang UI-nya bisa versi lama tanpa tombol terminal.
- Konsekuensinya, panel tidak menyatu sepenuhnya dengan UI React, dan buka/tutup serta ubah lebar diatur oleh main process.

Alternatifnya komponen React di dalam editor. Tampilannya lebih menyatu, tetapi halaman yang merender isi file jadi punya jalur ke shell.

## Bentuk

- **Tertutup:** strip sempit di kanan dengan tombol terminal.
- **Terbuka:** panel selebar 480px (minimal 320px, maksimal 60% jendela) dengan header berisi nama folder, "Jalankan Claude", "Restart", dan tutup. Tepi kirinya bisa digeser.
- **Shortcut:** Ctrl+` dan menu View → Terminal.
- Sesi baru dimulai saat panel pertama kali dibuka. Menyembunyikan panel tidak mematikan sesi.
- "Jalankan Claude" hanya aktif pada sesi yang belum pernah diketiki, supaya teksnya tidak masuk ke program yang sedang jalan.
- Setelah shell keluar, muncul pesan dan tombol "Restart".
- Menutup jendela, atau Restart, saat ada program berjalan di depan (misalnya `claude`) meminta konfirmasi.
- Warna mengikuti tema gelap app, font JetBrains Mono yang sudah ada.

## Komponen

| Bagian | Isi |
|---|---|
| `desktop/terminal/main` | Siklus hidup pty per jendela, handler IPC, tata letak dua tampilan |
| `desktop/terminal/preload` | API sempit: start, write, resize, restart, data, exit, buka/tutup, ubah lebar |
| `desktop/terminal/page` | `index.html` + skrip `xterm.js` (addon fit dan web-links), dimuat dari file lokal |

## Aturan keamanan

- Handler IPC hanya menerima pengirim dari tampilan terminal milik jendela tersebut.
- Folder kerja dan program ditentukan main process. Halaman tidak bisa memilihnya.
- Halaman terminal memakai CSP ketat (hanya file lokal), `sandbox` dan `contextIsolation` aktif, serta tidak bisa pindah halaman.
- Tampilan editor tetap tanpa preload.
- Tidak ada terminal lewat HTTP.
- Hanya link `http:` dan `https:` yang dibuka.

## Hal teknis yang harus dijaga

- Selama terminal fokus, shortcut menu dimatikan (`setIgnoreMenuShortcuts`). Ctrl+` ditangani terpisah. Salin dan tempel memakai Ctrl+Shift+C dan Ctrl+Shift+V.
- `node-pty` adalah modul native: dikecualikan dari bundle esbuild, disertakan dalam paket (`asarUnpack`), dan dibangun untuk versi Electron. Di mesin ini install script tidak selalu berjalan, jadi langkahnya perlu diverifikasi dan didokumentasikan.
- Pemakaian ulang server dan perbaikan simpan saat quit tetap berlaku.

## Pengujian

- Unit test untuk bagian murni: batas lebar panel, validasi pengirim, penyaringan link.
- Uji dengan Electron sungguhan: perintah dikirim dan keluarannya diterima, folder kerja benar, proses shell mati saat jendela ditutup.
- Cek bahwa tampilan editor tidak punya akses ke API terminal.
- Cek paket AppImage atau deb bisa membuka terminal.
- Manual oleh pengguna: login Claude, minta agent membuat flowchart, lihat hasilnya muncul, coba Ctrl+C, Ctrl+W, Ctrl+R.

## Branch

`feat/desktop-terminal` dari `feat/desktop-electron`, karena PR app desktop belum digabung.
