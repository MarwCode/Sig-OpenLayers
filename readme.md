# WebGIS Walkability dan Keselamatan Pejalan Kaki – Kota Pekanbaru

WebGIS untuk memetakan fasilitas pejalan kaki (*zebra cross*, trotoar, halte, dan jembatan penyeberangan orang) serta menilai tingkat *walkability* lima kawasan pedestrian di Kota Pekanbaru.

Proyek mata kuliah **Sistem Informasi Geografis**, Program Studi Teknik Informatika, Politeknik Caltex Riau (2026).

![OpenLayers](https://img.shields.io/badge/OpenLayers-10-1F6B75)
![Vite](https://img.shields.io/badge/Vite-8-646CFF)
![GeoJSON](https://img.shields.io/badge/data-GeoJSON%20WGS%2084-2E8B57)

![Tampilan halaman Peta](docs/tampilan-peta.jpg)

## Isi Proyek

| Data | Berkas | Isi |
|---|---|---|
| Point | `public/data/point.json` | 56 titik fasilitas pejalan kaki hasil survei, lengkap dengan kategori, kondisi, kawasan, dan foto |
| Polyline | `public/data/polyline.json` | 5 jalur pedestrian (J1–J5) yang disusuri saat survei |
| Polygon | `public/data/polygon.json` | 5 kawasan pedestrian (K1–K5), koridor 20 m di kiri dan kanan jalur |
| Hasil analisis | `public/data/analisis.json` | Skor 9 parameter, nilai *walkability index*, dan kelas setiap kawasan |

Survei dilakukan pada 29 September 2026 menggunakan Avenza Maps (56 titik, 61 foto).

## Hasil Walkability Index

| Kawasan | Nilai WI | Kelas |
|---|:---:|:---:|
| K3 Koridor Jalan Jenderal Sudirman | 72 | 🟢 Tinggi |
| K4 Kawasan Putri Kaca Mayang dan MAN 2 | 58 | 🟠 Sedang |
| K1 Kawasan Rumbai (sekitar PCR) | 52 | 🟠 Sedang |
| K5 Kawasan Masjid Agung dan RSUD | 51 | 🟠 Sedang |
| K2 Kawasan Simpang Sembilang | 37 | 🔴 Rendah |

## Fitur

- **Halaman Home**: profil web, ringkasan data, tabel *walkability index*, petunjuk membaca peta, dan anggota tim.
- **Empat layer data** di atas peta dasar OpenStreetMap: titik fasilitas, jalur pedestrian, batas kawasan, dan *walkability index*.
- **Filter**: *checkbox* layer dan kategori, *list box* kondisi, kelas *walkability*, dan kawasan.
- **Hasil filter**: daftar kawasan yang tampil per kelas beserta nilai WI dan jumlah titik.
- **Visualisasi**: ikon berbeda per kategori, tanda merah untuk fasilitas berkondisi buruk, warna jalur dan kawasan sesuai kelas.
- **Popup dan panel detail** titik maupun kawasan, termasuk grafik skor 9 parameter.
- **Pratinjau foto** layar penuh dan tombol **Buka di Google Maps** berdasarkan koordinat titik.
- Legenda yang bisa dibuka dan ditutup.

<p align="center">
  <img src="docs/filter.jpg" width="58%" alt="Panel filter">
  <img src="docs/detail-titik.jpg" width="38%" alt="Popup dan panel detail titik">
</p>

## Metode Penilaian

Penilaian mengacu pada **Global Walkability Index** (Krambeck, 2006) versi Asian Development Bank (Gota dkk., 2010). Setiap kawasan diberi skor 1–5 pada sembilan parameter dengan mencocokkan kondisi lapangan ke pedoman penilaian.

| No | Parameter | Bobot |
|:---:|---|:---:|
| 1 | Konflik jalur pejalan kaki dengan kendaraan | 15 |
| 2 | Ketersediaan jalur pejalan kaki | 25 |
| 3 | Ketersediaan penyeberangan | 10 |
| 4 | Keselamatan penyeberangan | 10 |
| 5 | Perilaku pengendara | 5 |
| 6 | Fasilitas pendukung (amenitas) | 10 |
| 7 | Infrastruktur penyandang disabilitas | 10 |
| 8 | Hambatan pada jalur | 10 |
| 9 | Keamanan dari kejahatan | 5 |

```
WI = Σ(bobot × skor) / Σbobot × 20
Kelas: Tinggi (> 70), Sedang (50–70), Rendah (< 50)
```

## Menjalankan Proyek

Butuh [Node.js](https://nodejs.org/) versi 20.19 ke atas.

```bash
npm install      # pasang dependensi (cukup sekali)
npm start        # jalankan di http://localhost:5173
npm run build    # hasil build ada di folder dist/
```

## Mengolah Ulang Data

Data GeoJSON dibuat dari data mentah oleh script Python. Jalankan ulang jika skor diubah (`data_mentah/skor_walkability.csv`) atau garis jalur diperbaiki (`data_mentah/jalur_digitasi.json`).

```bash
pip install shapely pyproj
python tools/olah_data.py
```

Script ini membersihkan data survei, menentukan kategori dan kondisi titik, membentuk jalur dan kawasan (buffer 20 m), menentukan kawasan setiap titik dengan analisis *point in polygon*, lalu menghitung *walkability index*.

## Struktur Folder

```
├── index.html               halaman Home
├── peta.html                halaman Peta
├── main.js                  logika peta (OpenLayers)
├── home.js                  ringkasan angka di halaman Home
├── style.css                tampilan kedua halaman
├── vite.config.js
├── public/
│   ├── data/                point, polyline, polygon, dan analisis (GeoJSON)
│   ├── foto/                foto survei
│   └── icon/                ikon kategori fasilitas
├── data_mentah/
│   ├── survey_avenza.json   data asli ekspor Avenza Maps
│   ├── skor_walkability.csv skor 9 parameter per kawasan
│   ├── jalur_digitasi.json  garis jalur hasil digitasi
│   └── foto_asli/           foto survei asli
├── tools/olah_data.py       pengolah data mentah menjadi GeoJSON
└── docs/                    gambar untuk README
```

## Referensi

- Krambeck, H. V. (2006). *The Global Walkability Index*. Massachusetts Institute of Technology. http://hdl.handle.net/1721.1/34409
- Gota, S., Fabian, H. G., Mejia, A. A., & Punte, S. S. (2010). *Walkability Surveys in Asian Cities*. 23rd ICTCT Workshop.
- Leather, J., Fabian, H., Gota, S., & Mejia, A. (2011). *Walkability and Pedestrian Facilities in Asian Cities: State and Issues*. Asian Development Bank.
- Peta dasar © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
