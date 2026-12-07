# Fokus elemen untuk Claude Code

## Tujuan
Saat developer mengklik elemen di canvas lalu mengirim pesan ke Claude di terminal Specsight, Claude langsung tahu elemen yang dimaksud dan tidak perlu membaca seluruh canvas. Alasannya: hemat token.

## Pendekatan
- **A. Hook `UserPromptSubmit` (dipilih):** isi elemen terpilih disisipkan ke setiap pesan. Otomatis dan memakai fitur resmi, tetapi hanya untuk Claude Code.
- B. Meniru integrasi editor: paling mulus, tetapi protokolnya tidak resmi dan pengerjaannya paling besar.
- C. Agent mengambil sendiri lewat skill: umum untuk agent apa pun, tetapi tidak otomatis.

## Cara kerja
1. **Aplikasi mencatat pilihan.** Editor mengirim `{ file, ids }` ke server lokal, yang menulis `.specsight/.history/selection.json` (folder ini sudah di-gitignore dan diabaikan watcher). Editor tetap tidak punya akses ke terminal.
2. **Hook membaca pilihan.** `skills/specsight/scripts/focus.mjs` (Node tanpa dependensi) mencetak, untuk tiap elemen terpilih: path file, id, rentang baris, isi `data`, koneksi masuk/keluar beserta label node tetangganya, dan komentar yang belum selesai. Disertai petunjuk singkat: baca hanya baris itu, jangan seluruh file.
3. **Terminal menandai dirinya** dengan env `SPECSIGHT_FOCUS_DIR`, berisi path `.specsight/` project jendela itu.
4. **Pemasangan:** `npx specsight-skill` menambahkan hook ke `settings.json` (project atau global, mengikuti pilihan instalasi), tanpa menimpa pengaturan lain dan tanpa dobel saat diperbarui.

## Keputusan yang saya usulkan (silakan koreksi)
- Hook hanya aktif di terminal Specsight. Claude di terminal lain tidak disisipi pilihan lama.
- Aplikasi menampilkan penanda kecil "Claude focus: <label>" (UI aplikasi berbahasa Inggris) dengan tombol × untuk mematikannya, karena Claude sendiri tidak menampilkan apa pun.
- Pilihan berlaku selama elemen masih terpilih. Klik area kosong, pindah file, atau tutup jendela akan menghapusnya.
- Node dan garis didukung, maksimal 10 elemen. Lebih dari itu hanya dikirim daftar id dan labelnya.
- Hook tidak pernah menggagalkan pesan: kalau ada yang salah atau tidak ada pilihan, ia diam.

## Di luar cakupan
- Pilihan teks di dokumen (PRD).
- Bagian di dalam satu node, misalnya satu pesan di diagram sequence atau satu kolom ERD. Yang dikirim seluruh node.
- Agent selain Claude Code.
- Claude bereaksi sendiri saat elemen diklik. Tidak ada yang terjadi sampai developer mengirim pesan.

## Selesai bila
- Klik satu node, tulis "ganti labelnya jadi X": Claude mengubah node itu tanpa membaca seluruh file.
- Tanpa pilihan, atau di luar terminal Specsight, tidak ada teks tambahan.
- Ada tes untuk keluaran `focus.mjs`, penulisan pilihan di server, dan pemasangan hook.

## Diserahkan ke pembuat
Format persis teks yang disisipkan, jeda pengiriman pilihan, dan letak penanda di UI.
