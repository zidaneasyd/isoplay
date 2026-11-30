# Laporan Audit Kode Isoplay

## Ringkasan

**Sumber audit:** `isoplay(3).zip`  
**Hasil akhir:** 177 tes lulus, 0 gagal, 1 dilewati dari 178 tes.  
**Pemeriksaan sintaks:** seluruh berkas JavaScript di `src/` dan `test/` lulus `node --check`.

Audit dilakukan pada modul aplikasi, kamera/canvas, model grid/elevasi/seleksi/objek, interaksi pointer dan picking, renderer, scheduler, kontrol UI, serta alur impor/ekspor dan Undo/Redo.

## Temuan dan perbaikan — Prev → Update

| Area | Prev | Update |
|---|---|---|
| Model elevasi: koordinat | `setHeightAt()` menerima koordinat pecahan/non-finite dan dapat mengembalikan `true`, meskipun nilai tidak dapat dibaca kembali dari indeks tile. | Koordinat harus berupa safe integer. Pembacaan koordinat invalid mengembalikan `0`; penulisan ditolak dengan `false`. |
| Model elevasi: ukuran grid | Konstruktor dan `resize()` menerima ukuran genap atau bukan bilangan bulat. Sistem indeks menggunakan pusat `(size - 1) / 2`, sehingga ukuran tersebut merusak pemetaan koordinat. | Konstruktor dan `resize()` memvalidasi ukuran sebagai bilangan bulat ganjil positif. Input invalid ditolak sebelum state berubah. |
| Model elevasi: batas data | `replaceHeights()` menerima data `Uint8Array` yang memiliki nilai lebih tinggi daripada `maxElevation` model. | Seluruh nilai diperiksa sebelum state diganti. Data di atas batas ditolak secara atomik. Batas `maxElevation` juga dibatasi ke rentang penyimpanan `Uint8Array` (0–255). |
| Akuntansi elevasi | Counter untuk level `0` tidak diinisialisasi dengan jumlah tile dasar saat model dibuat. | Counter level `0` dimulai dari `gridSize × gridSize`, sehingga hitungan internal konsisten sejak awal. |
| Impor JSON | Dua entri tile dengan koordinat sama diterima; entri terakhir diam-diam menimpa entri sebelumnya. | Koordinat tile duplikat ditolak sebelum scene aktif diubah. Tes integrasi memastikan impor invalid tidak merusak scene. |
| Tile picking di sumbu nol | Pembulatan koordinat negatif yang sangat dekat dengan nol dapat mengembalikan `-0`. | Hasil pembulatan dinormalisasi menjadi `0`, termasuk pada pemilihan dinding tile. |
| Cache modul | Query cache pada modul yang berubah masih memakai versi sebelumnya. | Versi query untuk entry point, model elevasi, dan interaksi tile diperbarui agar browser meminta modul hasil revisi. |

## Pengujian

### Hasil suite akhir

```text
1..178
# tests 178
# pass 177
# fail 0
# skipped 1
# duration_ms 2930.255184
```

Satu tes yang dilewati adalah `test/main-integration.test.js`. File tersebut memang diberi `test.skip` karena memakai selector UI lama (`add-object` dan `tile-selection`). Cakupan padanannya tersedia pada tes startup/lifecycle dan audit objek yang mengikuti UI Tile/Object saat ini.

### Kasus tambahan yang dipermanenkan

- Validasi ukuran grid ganjil dan batas maksimum elevasi.
- Koordinat pecahan, `NaN`, `Infinity`, `-Infinity`, dan integer di luar safe range.
- Resize invalid tanpa perubahan state.
- Impor tinggi di atas batas model secara atomik.
- Elevasi, rotasi, dan resize acak dibandingkan dengan model referensi.
- Picking pusat tile pada grid 3×3, 9×9, 31×31, dan 101×101.
- Transformasi kamera round-trip dengan variasi pan, zoom, dan ukuran viewport.
- Konsistensi occupancy objek setelah tambah, hapus, dan rotasi.
- Picking permukaan atas serta kedua sisi dinding pada beberapa level elevasi sampai 32.
- Impor JSON dengan koordinat tile duplikat.

### Stress check tambahan

Pemeriksaan acak terpisah juga dijalankan untuk memperluas cakupan di luar tes permanen:

- 30 rangkaian model elevasi × 250 operasi (7.500 operasi) dengan pengecekan hasil terhadap model referensi.
- 11.252 titik pusat tile pada grid 3×3 sampai 101×101.
- 2.000 round-trip transformasi kamera.
- 50 rangkaian model objek × 300 operasi (15.000 operasi) dengan pemeriksaan occupancy dan koordinat objek.

Seluruh pemeriksaan acak tersebut lulus.

## Berkas yang berubah

- `index.html`
- `src/modules/app/main.js`
- `src/modules/interaction/tile-interaction.js`
- `src/modules/models/elevation-model.js`
- `test/elevation-integration.test.js`
- `test/elevation-model.test.js`
- `test/broad-regression.test.js` (baru)

## Batas verifikasi

Pengujian otomatis dijalankan dengan Node.js dan DOM/canvas tiruan untuk skenario integrasi aplikasi. Pemeriksaan visual langsung melalui Chromium headless tidak berhasil diselesaikan karena proses Chromium macet pada lingkungan eksekusi ini. Karena itu, hasil ini **belum** menyatakan verifikasi visual manual di browser berhasil.

`package.json` hanya menyediakan script `npm test`; tidak tersedia script build atau lint khusus. Semua file JavaScript tetap diperiksa melalui `node --check`.

## Status

Perbaikan dan pengujian dilakukan pada salinan lokal dari ZIP yang diunggah. Tidak ada commit atau penulisan ke repository GitHub.
