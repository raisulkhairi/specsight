# Elemen "API call": bagian UI ini memanggil API apa

## Tujuan
Di canvas berisi gambar UI, developer memberi border pada satu section lalu menyatakan: section ini memanggil API tertentu dan memakai response tertentu. Contoh: `border → GET Services Content → response 200`. Pembaca canvas (dan Claude) langsung tahu datanya dari mana dan seperti apa bentuknya.

## Pendekatan
- **A. Elemen baru di samping gambar, disambung panah dari border (dipilih):** sesuai alur `border → API → response`.
- B. Label menempel di border: lebih ringkas, tetapi gambar HP yang kecil membuat label terpotong atau menutupi UI.
- C. Menyalin kartu kontrak API ke canvas: sudah bisa sekarang, tetapi terlalu besar dan tidak menunjukkan response mana yang dipakai.

## Cara kerja
```
[border] ──▶ ┌────────────────────────┐ ──▶ ┌─────────────────────────────┐
             │ GET  Services Content ↗│     │ 200 SUCCESS        (code)   │
             └────────────────────────┘     │ {                           │
                                            │   "source": "drpl",         │
                                            │   "data": { "services": …   │
                                            └─────────────────────────────┘
```
1. **Memilih API.** Pilih border, klik "Link API" di toolbar-nya. Muncul daftar kontrak API dari semua canvas di project (dikelompokkan per file, bisa dicari).
2. **Memilih response.** Setelah API dipilih, dialog otomatis pindah ke langkah berikutnya: daftar response API itu (misalnya 200, 400, 500), lengkap dengan cuplikan body-nya. Tombol kembali untuk ganti API.
3. **Memilih bagian response.** Setelah response dipilih, langkah ketiga menampilkan pohon struktur body-nya: object dan array saja, dengan jumlah item untuk array. Klik satu bagian (misalnya `data.services.content`), atau "Whole response". Isi array ditelusuri lewat item pertamanya (`data.package.offers[0].bonus`). Body yang bukan JSON, atau tanpa object/array di dalamnya, melewati langkah ini.
4. **Hasil.** Dibuat dua elemen di samping gambar, berderet ke kanan, dengan panah yang sudah tersambung:
   - elemen **API call**: hanya method dan judul (misalnya `GET Services Content`), tanpa URL. Menyimpan rujukan ke kontrak (file + id kontrak), jadi judul ikut berubah saat kontrak diedit. Tombol ↗ di elemen membuka file kontrak dan menyorot kontrak API-nya;
   - elemen **code block** (elemen yang sudah ada) berjudul `<status> <deskripsi>` (ditambah ` · <path>` bila satu bagian dipilih), berisi body response itu, atau hanya bagian yang dipilih, sebagai JSON.
   - Panah: border → API call → code block.
5. **Mengganti** API atau response: klik dua kali elemen API call, dialog yang sama terbuka. Isi code block yang tersambung diganti dengan response baru.
6. **Claude.** Saat border dipilih, konteks fokusnya menyebut `GET /content/v1/services → 200` lewat panah yang ada. Format elemen ditulis di `canvas-format.md` supaya Claude juga bisa membuatnya.

## Keputusan yang saya usulkan (silakan koreksi)
- Isi code block adalah **salinan** body response saat dipilih, karena code block adalah elemen biasa yang bisa diedit. Kalau body di kontrak berubah, code block tidak ikut berubah; memilih ulang response lewat klik dua kali akan menyegarkannya.
- Satu elemen API call untuk satu API dan satu response. Section yang memanggil dua API memakai dua elemen.
- Elemen API call juga bisa ditambahkan dari sidebar tanpa border; langkah memilih API dan response sama.
- Kalau kontrak dihapus, elemen API call menampilkan "API contract not found", bukan hilang.
- Teks antarmuka berbahasa Inggris, mengikuti aplikasi.

## Di luar cakupan
- Memilih lebih dari satu bagian sekaligus. Section yang memakai dua bagian memakai dua elemen API call.
- Memilih field bertipe teks atau angka saja; yang bisa dipilih hanya object dan array.
- Mengisi canvas `non login` secara otomatis. Developer yang menentukan border mana memanggil API apa.
- Memanggil API sungguhan.

## Selesai bila
- Di `non login`, memilih border → Link API → Services Content → 200 menghasilkan elemen API call dan code block berisi body 200, dengan panah border → API call → code block.
- Memilih API langsung membawa ke langkah memilih response.
- Mengubah judul atau method di kontrak langsung terlihat di elemen API call.
- Tombol ↗ di elemen API call membuka `API.canvas.json` dan menyorot kontraknya.
- Semua tetap ada setelah file ditutup dan dibuka lagi, dan ikut dalam ekspor SVG.
- Fokus Claude pada border menyebut API dan response-nya.
- Memilih `data.services.content` pada response 200 Global Search menghasilkan code block berjudul `200 SUCCESS · data.services.content` yang hanya berisi array itu.
