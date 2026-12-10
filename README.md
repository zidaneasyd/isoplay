# Isometric Wireframe Engine

## Menjalankan aplikasi

Aplikasi memakai JavaScript modules, jadi buka lewat server HTTP lokal (jangan buka `index.html` langsung sebagai `file://`). Dari folder proyek, jalankan:

```powershell
python -m http.server 8000
```

Lalu buka `http://localhost:8000` di browser.

## Struktur kode

- `index.html` berisi markup aplikasi.
- `styles.css` berisi gaya tampilan.
- `src/main.js` menjadi entry point dan saat ini masih mengatur state aplikasi serta integrasi fitur.
- `src/config.js` menyimpan konstanta engine.
- `src/geometry.js` berisi perhitungan geometri dan pemilihan tile yang tidak bergantung pada DOM.
- `src/map-codec.js` menangani encode/decode RLE untuk data elevasi.
- `src/terrain-model.js` berisi operasi data grid, preset, histogram, dan remap indeks tile.
- `src/history.js` mengelola stack undo/redo dan batas memori riwayat.
- `src/render-loop.js` mengatur render-on-demand dan pembaruan FPS.
- `src/input-controller.js` menghubungkan keyboard ke perintah aplikasi.
- `src/svg-renderer.js` menggambar garis medan dan kontur/outline seleksi ke SVG.
- `src/pointer-controller.js` menangani zoom, pan, hover, dan seleksi pointer.
- `src/map-io.js` membuat dan memvalidasi format JSON peta, serta mengelola unduh/pilih/drop berkas.
- `src/ui-controller.js` mengelola pesan status dan delegasi aksi toolbar.
- `src/terrain-controller.js` menjalankan operasi preset, resize, elevasi, impor, undo, dan redo.
- `src/app-state.js` menjadi sumber state bersama untuk data medan, kamera, render, dan input.
