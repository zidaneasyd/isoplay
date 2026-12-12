# Isometric Wireframe Engine

## Menjalankan aplikasi

Aplikasi memakai JavaScript modules, jadi buka lewat server HTTP lokal (jangan buka `index.html` langsung sebagai `file://`). Dari folder proyek, jalankan:

```powershell
python -m http.server 8000
```

Lalu buka `http://localhost:8000` di browser. Alternatif tanpa Python: `npm start`.

## Pengujian

```powershell
npm install                      # sekali, untuk Playwright
npx playwright install chromium  # sekali
npm test                         # tes unit (node:test, tanpa browser)
npm run test:e2e                 # tes end-to-end headless (Chromium)
```

Tes unit ada di `tests/unit/`, tes browser di `tests/e2e/run.mjs` (menjalankan server statis sendiri, jadi tidak perlu `http.server`).

## Mode Sprite

- Impor lewat **File › Impor Sprite…** atau drop file gambar ke kanvas; editor otomatis pindah ke mode Sprite.
- Posisi sprite disimpan relatif terhadap sudut atas grid (tile 0,0), sehingga sprite tetap menempel pada tile yang sama ketika luas grid diubah. Angka di HUD *Sprite* memakai koordinat ini.
- Drag = geser per kelipatan kisi isometrik, Shift+Drag = bebas per piksel, Shift+Panah = 1 px (menahan tombol dihitung satu langkah undo), Esc saat drag = batalkan geseran, Del = hapus.
- **Ekspor Base Map PNG** mencatat posisi gambar yang diekspor. Jika gambar yang diimpor berukuran sama persis dengan ekspor terakhir (mis. hasil Base Map yang sudah diwarnai di editor gambar), sprite langsung ditempatkan sejajar dengan grid. Catatan ini disimpan di `localStorage`.
- Riwayat undo/redo sprite terpisah dari riwayat terrain dan mengikuti mode yang aktif. Ekspor JSON menyimpan terrain, seleksi tile, objek, sprite, serta tampilan kamera.

## Struktur JSON peta

Ekspor memakai JSON versi 2 yang mengelompokkan data berdasarkan fungsinya: `grid` menyimpan ukuran dan metrik tile, `terrain` menyimpan elevasi plane datar atau hasil edit, `selection` berisi koordinat tile, `objects` berisi objek per tile, `sprite` menyimpan gambar beserta posisi/ukurannya, dan `view` menyimpan kamera serta toggle wireframe/preview. Elevasi ditulis per baris sebagai rentang `{ "level", "tiles" }` agar mudah dibaca tanpa mengulang nilai yang sama. Impor tetap menerima format versi 1; label preset lama diabaikan.

## Struktur kode

- `index.html` berisi markup aplikasi.
- `styles.css` berisi gaya tampilan.
- `src/main.js` menjadi entry point dan saat ini masih mengatur state aplikasi serta integrasi fitur.
- `src/config.js` menyimpan konstanta engine.
- `src/geometry.js` berisi perhitungan geometri dan pemilihan tile yang tidak bergantung pada DOM.
- `src/map-codec.js` menangani encode/decode RLE untuk data elevasi.
- `src/terrain-model.js` berisi operasi data grid, histogram, dan remap indeks tile.
- `src/history.js` mengelola stack undo/redo dan batas memori riwayat.
- `src/render-loop.js` mengatur render-on-demand dan pembaruan FPS.
- `src/input-controller.js` menghubungkan keyboard ke perintah aplikasi.
- `src/canvas-renderer.js` membangun geometri terrain, kontur/outline seleksi, dan hover untuk dirender pada Canvas.
- `src/pointer-controller.js` menangani zoom, pan, hover, dan seleksi pointer.
- `src/map-io.js` membuat dan memvalidasi format JSON peta, serta mengelola unduh/pilih/drop berkas.
- `src/ui-controller.js` mengelola pesan status dan delegasi aksi toolbar.
- `src/terrain-controller.js` menjalankan operasi resize, elevasi, impor, undo, dan redo.
- `src/sprite-controller.js` mengelola status sprite impor, snap grid isometrik, seleksi, dan riwayat undo/redo sprite.
- `src/app-state.js` menjadi sumber state bersama untuk data medan, kamera, render, dan input.

Canvas utama memakai backing store HiDPI dan mempertahankan pemrosesan terrain, culling, seleksi, serta riwayat data yang sama. Menu View menyediakan toggle wireframe, preview peta, statistik, pintasan, dan monitor FPS, sedangkan menu File menyediakan ekspor Base Map PNG serta impor gambar sprite untuk ditempatkan di mode Sprite.
