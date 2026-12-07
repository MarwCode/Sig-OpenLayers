import 'ol/ol.css';
import './style.css';
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import OSM from 'ol/source/OSM.js';
import VectorSource from 'ol/source/Vector.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import Overlay from 'ol/Overlay.js';
import ScaleLine from 'ol/control/ScaleLine.js';
import { defaults as defaultControls } from 'ol/control/defaults.js';
import { Style, Icon, Stroke, Fill, Text, Circle as CircleStyle } from 'ol/style.js';
import { createEmpty, extend } from 'ol/extent.js';
import { toLonLat } from 'ol/proj.js';
import { getDistance } from 'ol/sphere.js';

// -------------------------------------------------------------------------
// Konfigurasi kategori titik dan kelas walkability
// -------------------------------------------------------------------------
const KATEGORI = {
  'Zebra cross': { icon: 'icon/zebra.svg', warna: '#2563eb' },
  'Trotoar': { icon: 'icon/trotoar.svg', warna: '#7c3aed' },
  'Halte': { icon: 'icon/halte.svg', warna: '#0d9488' },
  'Jembatan penyeberangan': { icon: 'icon/jpo.svg', warna: '#be185d' },
  'Lainnya': { icon: 'icon/lainnya.svg', warna: '#6b7280' },
};

const KELAS = {
  Tinggi: '#1a9850',
  Sedang: '#f39c12',
  Rendah: '#d73027',
};

const KONDISI = {
  Baik: '#15803d',
  Cukup: '#a16207',
  Buruk: '#dc2626',
};

// Status filter (diubah oleh checkbox dan list box)
const filter = {
  layer: { titik: true, jalur: true, kawasan: true, wi: true },
  kategori: new Set(Object.keys(KATEGORI)),
  kelas: 'semua',
  kawasan: 'semua',
  kondisi: 'semua',
};

let hover = null;      // fitur yang sedang disorot kursor
let terpilih = null;   // fitur yang sedang dibuka popup-nya
let sorotKawasan = null; // kawasan yang detailnya sedang dibuka di panel kanan
const URUT_KELAS = ['Tinggi', 'Sedang', 'Rendah'];

// -------------------------------------------------------------------------
// Fungsi bantu
// -------------------------------------------------------------------------
const format = new GeoJSON({ featureProjection: 'EPSG:3857' });

async function muatGeoJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Gagal memuat ' + url);
  return res.json();
}

function hexAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function lolosFilterKawasan(kode, kelas) {
  if (filter.kelas !== 'semua' && kelas !== filter.kelas) return false;
  if (filter.kawasan !== 'semua' && kode !== filter.kawasan) return false;
  return true;
}

function lolosFilter(feature, jenis) {
  if (!filter.layer[jenis]) return false;
  if (jenis === 'titik' && !filter.kategori.has(feature.get('kategori'))) return false;
  if (jenis === 'titik' && filter.kondisi !== 'semua' && feature.get('kondisi') !== filter.kondisi) return false;
  return lolosFilterKawasan(feature.get('kode_kawasan'), feature.get('kelas'));
}

function formatWaktu(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleString('id-ID', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB';
}

function angka(n, digit = 0) {
  return Number(n).toLocaleString('id-ID', { maximumFractionDigits: digit });
}

// -------------------------------------------------------------------------
// Style (visualisasi): ikon per kategori, warna per kelas, ukuran saat disorot
// -------------------------------------------------------------------------
const cacheIkon = {};
function styleTitik(feature) {
  if (!lolosFilter(feature, 'titik')) return null;
  const kat = feature.get('kategori');
  const besar = feature === hover || feature === terpilih;
  const buruk = feature.get('kondisi') === 'Buruk';
  const kunci = kat + (besar ? '-besar' : '') + (buruk ? '-buruk' : '');
  if (!cacheIkon[kunci]) {
    const gaya = [new Style({
      image: new Icon({
        src: (KATEGORI[kat] || KATEGORI.Lainnya).icon,
        anchor: [0.5, 1],
        width: besar ? 38 : 28,
        height: besar ? 49 : 36,
      }),
      zIndex: besar ? 10 : 1,
    })];
    if (buruk) {
      // tanda merah kecil di kanan atas ikon untuk fasilitas berkondisi buruk
      gaya.push(new Style({
        image: new CircleStyle({
          radius: besar ? 6 : 5,
          fill: new Fill({ color: KONDISI.Buruk }),
          stroke: new Stroke({ color: '#ffffff', width: 2 }),
          displacement: besar ? [14, 44] : [10, 32],
        }),
        zIndex: besar ? 11 : 2,
      }));
    }
    cacheIkon[kunci] = gaya;
  }
  return cacheIkon[kunci];
}

function styleJalur(feature) {
  if (!lolosFilter(feature, 'jalur')) return null;
  const warna = KELAS[feature.get('kelas')] || '#555';
  const tebal = feature === hover || feature === terpilih || feature.get('kode_kawasan') === sorotKawasan ? 9 : 6;
  return [
    new Style({ stroke: new Stroke({ color: '#ffffff', width: tebal + 4, lineCap: 'round', lineJoin: 'round' }) }),
    new Style({ stroke: new Stroke({ color: warna, width: tebal, lineCap: 'round', lineJoin: 'round' }) }),
  ];
}

function styleKawasan(feature, resolution) {
  if (!lolosFilter(feature, 'kawasan')) return null;
  const sorot = feature === hover || feature === terpilih || feature.get('kode') === sorotKawasan;
  return new Style({
    stroke: new Stroke({ color: sorot ? '#111827' : '#374151', width: sorot ? 3 : 1.6, lineDash: [8, 6] }),
    fill: new Fill({ color: 'rgba(255,255,255,0.01)' }), // agar area tetap bisa diklik
    text: resolution < 30 ? new Text({
      text: feature.get('kode'),
      font: 'bold 14px "Segoe UI", Arial, sans-serif',
      fill: new Fill({ color: '#111827' }),
      stroke: new Stroke({ color: '#ffffff', width: 4 }),
      offsetX: 26,
      overflow: true,
    }) : undefined,
  });
}

function styleWI(feature) {
  if (!lolosFilter(feature, 'wi')) return null;
  const warna = feature.get('warna') || KELAS[feature.get('kelas')];
  const sorot = feature === hover || feature === terpilih || feature.get('kode_kawasan') === sorotKawasan;
  return new Style({
    fill: new Fill({ color: hexAlpha(warna, sorot ? 0.55 : 0.35) }),
    stroke: new Stroke({ color: warna, width: 1.5 }),
  });
}

// -------------------------------------------------------------------------
// Layer
// -------------------------------------------------------------------------
const sumber = {
  titik: new VectorSource(),
  jalur: new VectorSource(),
  kawasan: new VectorSource(),
  wi: new VectorSource(),
};

const layer = {
  wi: new VectorLayer({ source: sumber.wi, style: styleWI, zIndex: 1 }),
  kawasan: new VectorLayer({ source: sumber.kawasan, style: styleKawasan, zIndex: 2 }),
  jalur: new VectorLayer({ source: sumber.jalur, style: styleJalur, zIndex: 3 }),
  titik: new VectorLayer({ source: sumber.titik, style: styleTitik, zIndex: 4 }),
};
Object.entries(layer).forEach(([nama, l]) => l.set('nama', nama));

const popup = new Overlay({
  element: document.getElementById('popup'),
  autoPan: { animation: { duration: 250 }, margin: 40 },
});

const map = new Map({
  target: 'map',
  layers: [new TileLayer({ source: new OSM() }), layer.wi, layer.kawasan, layer.jalur, layer.titik],
  overlays: [popup],
  controls: defaultControls().extend([new ScaleLine()]),
  view: new View({ center: [11292000, 60500], zoom: 13 }),
});

// -------------------------------------------------------------------------
// Muat data: point, polyline, polygon, dan hasil analisis
// -------------------------------------------------------------------------
async function muatData() {
  const [point, polyline, polygon, analisis] = await Promise.all([
    muatGeoJSON('data/point.json'),
    muatGeoJSON('data/polyline.json'),
    muatGeoJSON('data/polygon.json'),
    muatGeoJSON('data/analisis.json'),
  ]);

  // gabungkan hasil analisis (nilai WI dan kelas) ke setiap kawasan
  const hasil = {};
  analisis.features.forEach((f) => { hasil[f.properties.kode_kawasan] = f.properties; });
  const tempel = (props, kode) => {
    const h = hasil[kode] || {};
    props.kelas = h.kelas;
    props.nilai_wi = h.nilai_wi;
  };
  point.features.forEach((f) => tempel(f.properties, f.properties.kode_kawasan));
  polyline.features.forEach((f) => tempel(f.properties, f.properties.kode_kawasan));
  polygon.features.forEach((f) => {
    f.properties.kode_kawasan = f.properties.kode;
    tempel(f.properties, f.properties.kode);
  });

  sumber.titik.addFeatures(format.readFeatures(point));
  sumber.jalur.addFeatures(format.readFeatures(polyline));
  sumber.kawasan.addFeatures(format.readFeatures(polygon));
  sumber.wi.addFeatures(format.readFeatures(analisis));
  sumber.wi.set('parameter', analisis.parameter || []);

  buatDaftarKategori();
  buatDaftarKawasan(polygon);
  terapkanParameterURL();
  segarkan();
  zoomKeData();
}

// -------------------------------------------------------------------------
// Panel filter
// -------------------------------------------------------------------------
function buatDaftarKategori() {
  const wadah = document.getElementById('daftar-kategori');
  const legenda = document.getElementById('legenda-kategori');
  const jumlah = {};
  sumber.titik.getFeatures().forEach((f) => {
    jumlah[f.get('kategori')] = (jumlah[f.get('kategori')] || 0) + 1;
  });
  Object.entries(KATEGORI).forEach(([nama, k]) => {
    if (!jumlah[nama]) return; // kategori tanpa data tidak ditampilkan
    const label = document.createElement('label');
    label.className = 'cek';
    label.innerHTML = `<input type="checkbox" data-kategori="${nama}" checked />
      <img src="${k.icon}" alt="" class="ikon-kecil" /> ${nama}
      <span class="jml" data-jml-kategori="${nama}">${jumlah[nama]}</span>`;
    wadah.appendChild(label);
    legenda.insertAdjacentHTML('beforeend',
      `<div class="lg"><img src="${k.icon}" alt="" class="ikon-kecil" />${nama}</div>`);
  });
  wadah.addEventListener('change', (e) => {
    const nama = e.target.dataset.kategori;
    if (!nama) return;
    if (e.target.checked) filter.kategori.add(nama);
    else filter.kategori.delete(nama);
    segarkan();
  });
}

function buatDaftarKawasan(polygon) {
  const pilih = document.getElementById('pilih-kawasan');
  polygon.features.forEach((f) => {
    const p = f.properties;
    pilih.insertAdjacentHTML('beforeend', `<option value="${p.kode}">${p.kode} ${p.nama}</option>`);
  });
}

document.querySelectorAll('input[data-layer]').forEach((cb) => {
  cb.addEventListener('change', () => {
    filter.layer[cb.dataset.layer] = cb.checked;
    segarkan();
  });
});

document.getElementById('pilih-kondisi').addEventListener('change', (e) => {
  filter.kondisi = e.target.value;
  segarkan();
});

document.getElementById('pilih-kelas').addEventListener('change', (e) => {
  filter.kelas = e.target.value;
  segarkan();
  zoomKeData();
});

document.getElementById('pilih-kawasan').addEventListener('change', (e) => {
  filter.kawasan = e.target.value;
  segarkan();
  zoomKeData();
});

document.getElementById('tombol-panel').addEventListener('click', () => {
  document.getElementById('panel').classList.toggle('buka');
});

function perbaruiJumlah() {
  ['titik', 'jalur', 'kawasan', 'wi'].forEach((jenis) => {
    const n = sumber[jenis].getFeatures().filter((f) => lolosFilter(f, jenis)).length;
    document.getElementById('jml-' + jenis).textContent = n;
  });
  document.querySelectorAll('[data-jml-kategori]').forEach((el) => {
    const kat = el.dataset.jmlKategori;
    const n = sumber.titik.getFeatures().filter((f) => f.get('kategori') === kat
      && (filter.kondisi === 'semua' || f.get('kondisi') === filter.kondisi)
      && lolosFilterKawasan(f.get('kode_kawasan'), f.get('kelas'))).length;
    el.textContent = n;
  });
}

function segarkan() {
  Object.values(layer).forEach((l) => l.changed());
  perbaruiJumlah();
  perbaruiHasilFilter();
  if (terpilih && !lolosFilter(terpilih, terpilih.get('_jenis'))) tutupPopup();
}

function zoomKeData() {
  const ext = createEmpty();
  ['wi', 'jalur', 'titik'].forEach((jenis) => {
    sumber[jenis].getFeatures().forEach((f) => {
      if (lolosFilterKawasan(f.get('kode_kawasan'), f.get('kelas'))) extend(ext, f.getGeometry().getExtent());
    });
  });
  if (isFinite(ext[0])) {
    map.getView().fit(ext, { padding: [60, 60, 60, 60], maxZoom: 17, duration: 600 });
  }
}

// -------------------------------------------------------------------------
// Popup informasi
// -------------------------------------------------------------------------
function chipKelas(kelas) {
  return `<span class="chip" style="background:${KELAS[kelas] || '#555'}">${kelas || '-'}</span>`;
}

function isiPopupTitik(f) {
  const k = KATEGORI[f.get('kategori')] || KATEGORI.Lainnya;
  const foto = f.get('foto') || [];
  let galeri = '';
  if (foto.length) {
    galeri = `<img class="foto-utama" src="${foto[0]}" data-titik="${f.get('id')}" alt="Foto ${f.get('nama')}" title="Klik untuk memperbesar" />`;
    if (foto.length > 1) {
      galeri += '<div class="foto-kecil">' + foto.map((src, i) =>
        `<img src="${src}" data-foto="${src}" class="${i === 0 ? 'aktif' : ''}" alt="" />`).join('') + '</div>';
    }
  }
  return `
    <div class="pop-kepala"><img src="${k.icon}" class="ikon-pop" alt="" />
      <div><div class="pop-kat" style="color:${k.warna}">${f.get('kategori')}</div>
      <h3>${f.get('nama')}</h3></div></div>
    <table class="pop-tabel">
      <tr><td>Kawasan</td><td>${f.get('kode_kawasan')} ${f.get('nama_kawasan')}</td></tr>
      <tr><td>Kondisi</td><td><span class="chip" style="background:${KONDISI[f.get('kondisi')] || '#6b7280'}">${f.get('kondisi')}</span>
        ${f.get('keterangan_kondisi') || ''}</td></tr>
      <tr><td>Walkability kawasan</td><td>${chipKelas(f.get('kelas'))} WI ${angka(f.get('nilai_wi'), 1)}</td></tr>
      <tr><td>Waktu survei</td><td>${formatWaktu(f.get('waktu_survei'))}</td></tr>
      ${f.get('catatan') ? `<tr><td>Catatan</td><td>${f.get('catatan')}</td></tr>` : ''}
    </table>${galeri}`;
}

function isiPopupKawasan(kode) {
  const a = sumber.wi.getFeatures().find((x) => x.get('kode_kawasan') === kode);
  const k = sumber.kawasan.getFeatures().find((x) => x.get('kode') === kode);
  if (!a || !k) return '';
  const param = sumber.wi.get('parameter');
  const bar = param.map((p) => {
    const s = a.get(p.kode);
    return `<div class="bar-baris"><span class="bar-nama" title="Bobot ${p.bobot}">${p.nama}</span>
      <span class="bar"><span style="width:${s * 20}%;background:${a.get('warna')}"></span></span>
      <span class="bar-nilai">${s}</span></div>`;
  }).join('');
  return `
    <div class="pop-kat">Kawasan pedestrian ${kode}</div>
    <h3>${a.get('nama_kawasan')}</h3>
    <div class="wi-besar"><span class="wi-angka" style="color:${a.get('warna')}">${angka(a.get('nilai_wi'), 1)}</span>
      <span>${chipKelas(a.get('kelas'))}<br /><small>${a.get('kategori_gwi')}</small></span></div>
    <table class="pop-tabel">
      <tr><td>Fasilitas</td><td>${k.get('jumlah_zebra_cross')} zebra cross, ${k.get('jumlah_trotoar')} trotoar,
        ${k.get('jumlah_halte')} halte${k.get('jumlah_jpo') ? `, ${k.get('jumlah_jpo')} JPO` : ''}</td></tr>
      <tr><td>Kondisi buruk</td><td>${a.get('jumlah_kondisi_buruk')} dari ${a.get('jumlah_fasilitas')} fasilitas</td></tr>
      <tr><td>Panjang jalur</td><td>${angka(a.get('panjang_jalur_m'))} m</td></tr>
      <tr><td>Penyeberangan</td><td>${angka(a.get('penyeberangan_per_km'), 1)} per km</td></tr>
      <tr><td>Luas kawasan</td><td>${angka(k.get('luas_m2') / 10000, 2)} ha</td></tr>
    </table>
    <div class="sub-judul">Skor parameter (1–5)</div>${bar}
    <p class="catatan">${a.get('catatan')}</p>
    <div class="sub-judul">Titik fasilitas di kawasan ini</div>
    <ul class="daftar-titik">${sumber.titik.getFeatures().filter((f) => f.get('kode_kawasan') === kode)
    .sort((x, y) => x.get('kategori').localeCompare(y.get('kategori')) || x.get('nama').localeCompare(y.get('nama')))
    .map((f) => barisTitik(f)).join('')}</ul>`;
}

function bukaPopup(feature, jenis, koordinat) {
  if (jenis !== 'titik') {
    // jalur dan kawasan: informasinya ditampilkan di panel kanan
    tutupPopup();
    bukaDetailKawasan(feature.get('kode_kawasan'));
    return;
  }
  feature.set('_jenis', jenis, true);
  document.getElementById('popup-content').innerHTML = isiPopupTitik(feature);
  bukaDetailTitik(feature);
  const sebelumnya = terpilih;
  terpilih = feature;
  if (sebelumnya) sebelumnya.changed();
  feature.changed();
  popup.setPosition(jenis === 'titik' ? feature.getGeometry().getCoordinates() : koordinat);
}

function tutupPopup() {
  popup.setPosition(undefined);
  const lama = terpilih;
  terpilih = null;
  if (lama) lama.changed();
}

// klik di popup atau panel kanan: ganti foto, buka detail titik/kawasan, salin koordinat
function tanganiKlik(e) {
  const wadah = e.currentTarget;
  if (e.target.classList.contains('foto-utama')) {
    bukaLightbox(e.target.dataset.titik, e.target.getAttribute('src'));
    return;
  }
  const src = e.target.dataset && e.target.dataset.foto;
  if (src) {
    wadah.querySelector('.foto-utama').src = src;
    wadah.querySelectorAll('.foto-kecil img').forEach((img) => img.classList.toggle('aktif', img === e.target));
    return;
  }
  const tTitik = e.target.closest('[data-detail-titik]');
  if (tTitik) {
    const f = sumber.titik.getFeatures().find((x) => String(x.get('id')) === tTitik.dataset.detailTitik);
    if (!f) return;
    bukaPopup(f, 'titik');
    map.getView().animate({ center: f.getGeometry().getCoordinates(), duration: 400 });
    return;
  }
  const tKawasan = e.target.closest('[data-detail-kawasan]');
  if (tKawasan) {
    e.preventDefault();
    bukaDetailKawasan(tKawasan.dataset.detailKawasan);
    zoomKeKawasan(tKawasan.dataset.detailKawasan);
    return;
  }
  const salin = e.target.closest('[data-salin]');
  if (salin) {
    const teks = salin.dataset.salin;
    const selesai = () => { salin.textContent = 'Koordinat disalin'; setTimeout(() => { salin.textContent = 'Salin koordinat'; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(teks).then(selesai, () => window.prompt('Salin koordinat:', teks));
    else window.prompt('Salin koordinat:', teks);
  }
}
document.getElementById('popup-content').addEventListener('click', tanganiKlik);

// -------------------------------------------------------------------------
// Pratinjau foto layar penuh
// -------------------------------------------------------------------------
const lightbox = document.createElement('div');
lightbox.className = 'lightbox';
lightbox.hidden = true;
lightbox.innerHTML = `
  <button type="button" class="lb-tutup" aria-label="Tutup foto">&times;</button>
  <button type="button" class="lb-geser lb-kiri" aria-label="Foto sebelumnya">&#8249;</button>
  <figure><img alt="" /><figcaption></figcaption></figure>
  <button type="button" class="lb-geser lb-kanan" aria-label="Foto berikutnya">&#8250;</button>`;
document.body.appendChild(lightbox);
const lb = { foto: [], i: 0, nama: '' };

function tampilLightbox() {
  lightbox.querySelector('img').src = lb.foto[lb.i];
  lightbox.querySelector('img').alt = 'Foto ' + lb.nama;
  lightbox.querySelector('figcaption').textContent = lb.foto.length > 1
    ? `${lb.nama} (foto ${lb.i + 1} dari ${lb.foto.length})` : lb.nama;
  lightbox.querySelectorAll('.lb-geser').forEach((b) => { b.hidden = lb.foto.length < 2; });
}

function bukaLightbox(idTitik, srcAwal) {
  const f = sumber.titik.getFeatures().find((x) => String(x.get('id')) === String(idTitik));
  if (!f) return;
  lb.foto = f.get('foto') || [];
  if (!lb.foto.length) return;
  lb.nama = f.get('nama');
  lb.i = Math.max(0, lb.foto.indexOf(srcAwal));
  tampilLightbox();
  lightbox.hidden = false;
  lightbox.querySelector('.lb-tutup').focus();
}

function geserFoto(arah) {
  lb.i = (lb.i + arah + lb.foto.length) % lb.foto.length;
  tampilLightbox();
}

lightbox.querySelector('.lb-tutup').addEventListener('click', () => { lightbox.hidden = true; });
lightbox.querySelector('.lb-kiri').addEventListener('click', () => geserFoto(-1));
lightbox.querySelector('.lb-kanan').addEventListener('click', () => geserFoto(1));
lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.hidden = true; });
document.addEventListener('keydown', (e) => {
  if (lightbox.hidden) return;
  if (e.key === 'Escape') lightbox.hidden = true;
  if (e.key === 'ArrowLeft') geserFoto(-1);
  if (e.key === 'ArrowRight') geserFoto(1);
});
document.getElementById('detail-isi').addEventListener('click', tanganiKlik);

// -------------------------------------------------------------------------
// Panel kanan: detail kawasan dan detail titik
// -------------------------------------------------------------------------
function bukaPanelDetail(html, kodeKawasan = null) {
  const panel = document.getElementById('detail');
  const isi = document.getElementById('detail-isi');
  isi.innerHTML = html;
  const baruDibuka = panel.hidden;
  panel.hidden = false;
  panel.scrollTop = 0;
  if (baruDibuka) map.updateSize();
  sorotKawasan = kodeKawasan;
  ['wi', 'kawasan', 'jalur'].forEach((n) => layer[n].changed());
}

function tutupDetail() {
  document.getElementById('detail').hidden = true;
  map.updateSize();
  sorotKawasan = null;
  ['wi', 'kawasan', 'jalur'].forEach((n) => layer[n].changed());
}

document.getElementById('tutup-detail').onclick = function () {
  tutupDetail();
  return false;
};

function barisTitik(f, jarak) {
  const k = KATEGORI[f.get('kategori')] || KATEGORI.Lainnya;
  return `<li><button type="button" class="baris-titik" data-detail-titik="${f.get('id')}">
    <img src="${k.icon}" alt="" class="ikon-kecil" />
    <span class="bt-nama">${f.get('nama')}<small>${f.get('kategori')}${jarak != null ? `, ${angka(jarak)} m` : ''}</small></span>
    <span class="chip" style="background:${KONDISI[f.get('kondisi')] || '#6b7280'}">${f.get('kondisi')}</span>
  </button></li>`;
}

function bukaDetailKawasan(kode) {
  const html = isiPopupKawasan(kode);
  if (html) bukaPanelDetail(html, kode);
}

function bukaDetailTitik(f) {
  const k = KATEGORI[f.get('kategori')] || KATEGORI.Lainnya;
  const [lon, lat] = toLonLat(f.getGeometry().getCoordinates());
  const koordinat = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  const foto = f.get('foto') || [];
  let galeri = '';
  if (foto.length) {
    galeri = `<img class="foto-utama" src="${foto[0]}" data-titik="${f.get('id')}" alt="Foto ${f.get('nama')}" title="Klik untuk memperbesar" />`;
    if (foto.length > 1) {
      galeri += '<div class="foto-kecil">' + foto.map((src, i) =>
        `<img src="${src}" data-foto="${src}" class="${i === 0 ? 'aktif' : ''}" alt="" />`).join('') + '</div>';
    }
  }
  const terdekat = sumber.titik.getFeatures()
    .filter((x) => x !== f && x.get('kode_kawasan') === f.get('kode_kawasan'))
    .map((x) => ({ f: x, d: getDistance([lon, lat], toLonLat(x.getGeometry().getCoordinates())) }))
    .sort((a, b) => a.d - b.d).slice(0, 5);
  const html = `
    <div class="pop-kepala"><img src="${k.icon}" class="ikon-pop" alt="" />
      <div><div class="pop-kat" style="color:${k.warna}">${f.get('kategori')}</div>
      <h3>${f.get('nama')}</h3></div></div>
    ${galeri}
    <div class="tombol-baris">
      <a class="tombol-kecil utama" href="https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}" target="_blank" rel="noopener">Buka di Google Maps</a>
      <button type="button" class="tombol-kecil" data-salin="${koordinat}">Salin koordinat</button>
    </div>
    <table class="pop-tabel">
      <tr><td>Kategori</td><td>${f.get('kategori')} (${f.get('sumber_kategori')})</td></tr>
      <tr><td>Kondisi</td><td><span class="chip" style="background:${KONDISI[f.get('kondisi')] || '#6b7280'}">${f.get('kondisi')}</span>
        ${f.get('keterangan_kondisi') || ''}</td></tr>
      <tr><td>Kawasan</td><td><a href="#" data-detail-kawasan="${f.get('kode_kawasan')}">${f.get('kode_kawasan')} ${f.get('nama_kawasan')}</a></td></tr>
      <tr><td>Walkability kawasan</td><td>${chipKelas(f.get('kelas'))} WI ${angka(f.get('nilai_wi'), 1)}</td></tr>
      <tr><td>Waktu survei</td><td>${formatWaktu(f.get('waktu_survei'))}</td></tr>
      <tr><td>Koordinat</td><td>${koordinat} (WGS 84)</td></tr>
      <tr><td>Nama di Avenza</td><td>${f.get('nama_asli')}</td></tr>
      <tr><td>Jumlah foto</td><td>${foto.length} foto</td></tr>
      ${f.get('catatan') ? `<tr><td>Catatan</td><td>${f.get('catatan')}</td></tr>` : ''}
    </table>
    <div class="sub-judul">Fasilitas terdekat di kawasan yang sama</div>
    <ul class="daftar-titik">${terdekat.map((t) => barisTitik(t.f, t.d)).join('')}</ul>`;
  bukaPanelDetail(html, null);
}

// -------------------------------------------------------------------------
// Hasil filter: kawasan yang tampil dikelompokkan per kelas walkability
// -------------------------------------------------------------------------
function perbaruiHasilFilter() {
  const wadah = document.getElementById('hasil-filter');
  const kawasan = sumber.wi.getFeatures().map((f) => f.getProperties());
  const tampil = kawasan.filter((k) => lolosFilterKawasan(k.kode_kawasan, k.kelas));
  if (filter.kelas === 'semua' && filter.kawasan === 'semua') {
    wadah.innerHTML = '<p class="hf-kosong">Pilih kelas walkability atau kawasan untuk melihat daftar kawasannya.</p>';
    return;
  }
  const reset = '<button type="button" class="tombol-teks" data-reset>Hapus filter kelas dan kawasan</button>';
  if (!tampil.length) {
    const k = kawasan.find((x) => x.kode_kawasan === filter.kawasan);
    wadah.innerHTML = `<p class="hf-kosong">Tidak ada kawasan yang cocok.${k
      ? ` ${k.kode_kawasan} termasuk kelas ${k.kelas}, bukan ${filter.kelas}.` : ''}</p>${reset}`;
    return;
  }
  const jumlahTitik = (kode) => sumber.titik.getFeatures().filter((f) => f.get('kode_kawasan') === kode
    && lolosFilter(f, 'titik')).length;
  wadah.innerHTML = URUT_KELAS.map((kelas) => {
    const isi = tampil.filter((k) => k.kelas === kelas).sort((a, b) => b.nilai_wi - a.nilai_wi);
    if (!isi.length) return '';
    return `<div class="hf-kelas"><span class="sw" style="background:${KELAS[kelas]}66;border-color:${KELAS[kelas]}"></span>
      Kelas ${kelas} <span class="jml">${isi.length}</span></div>
      ${isi.map((k) => `<button type="button" class="hf-baris" data-kawasan="${k.kode_kawasan}">
        <b>${k.kode_kawasan}</b> ${k.nama_kawasan}
        <span class="hf-info">WI ${angka(k.nilai_wi, 1)}, ${jumlahTitik(k.kode_kawasan)} titik tampil</span></button>`).join('')}`;
  }).join('') + reset;
}

document.getElementById('hasil-filter').addEventListener('click', (e) => {
  const baris = e.target.closest('[data-kawasan]');
  if (baris) {
    bukaDetailKawasan(baris.dataset.kawasan);
    zoomKeKawasan(baris.dataset.kawasan);
    return;
  }
  if (e.target.closest('[data-reset]')) {
    filter.kelas = 'semua';
    filter.kawasan = 'semua';
    document.getElementById('pilih-kelas').value = 'semua';
    document.getElementById('pilih-kawasan').value = 'semua';
    segarkan();
    zoomKeData();
  }
});

function zoomKeKawasan(kode) {
  const f = sumber.wi.getFeatures().find((x) => x.get('kode_kawasan') === kode);
  if (f) map.getView().fit(f.getGeometry().getExtent(), { padding: [60, 60, 60, 60], maxZoom: 17, duration: 600 });
}

// Parameter URL (dipakai tautan dari halaman Home): ?kawasan=K3, ?kondisi=Buruk, ?kategori=Halte, ?kelas=Tinggi
function terapkanParameterURL() {
  const q = new URLSearchParams(location.search);
  const kawasan = q.get('kawasan');
  if (kawasan && sumber.wi.getFeatures().some((f) => f.get('kode_kawasan') === kawasan)) {
    filter.kawasan = kawasan;
    document.getElementById('pilih-kawasan').value = kawasan;
  }
  if (KONDISI[q.get('kondisi')]) {
    filter.kondisi = q.get('kondisi');
    document.getElementById('pilih-kondisi').value = filter.kondisi;
  }
  if (KELAS[q.get('kelas')]) {
    filter.kelas = q.get('kelas');
    document.getElementById('pilih-kelas').value = filter.kelas;
  }
  if (KATEGORI[q.get('kategori')]) {
    filter.kategori = new Set([q.get('kategori')]);
    document.querySelectorAll('[data-kategori]').forEach((cb) => { cb.checked = cb.dataset.kategori === q.get('kategori'); });
  }
}

document.getElementById('popup-closer').onclick = function () {
  tutupPopup();
  return false;
};

function fiturDiPiksel(pixel) {
  let hasil = null;
  map.forEachFeatureAtPixel(pixel, (feature, l) => {
    hasil = { feature, jenis: l.get('nama') };
    return true; // ambil fitur paling atas (titik > jalur > kawasan > WI)
  }, { hitTolerance: 4 });
  return hasil;
}

map.on('singleclick', (evt) => {
  const hasil = fiturDiPiksel(evt.pixel);
  if (hasil) bukaPopup(hasil.feature, hasil.jenis, evt.coordinate);
  else tutupPopup();
});

map.on('pointermove', (evt) => {
  if (evt.dragging) return;
  const hasil = fiturDiPiksel(evt.pixel);
  const fitur = hasil ? hasil.feature : null;
  map.getTargetElement().style.cursor = fitur ? 'pointer' : '';
  if (fitur !== hover) {
    const lama = hover;
    hover = fitur;
    if (lama) lama.changed();
    if (fitur) fitur.changed();
  }
});

muatData().catch((err) => {
  document.getElementById('map').insertAdjacentHTML('beforeend',
    `<div class="galat">Data gagal dimuat: ${err.message}</div>`);
  console.error(err);
});

// akses untuk pengujian saat mode pengembangan saja
if (import.meta.env.DEV) window.__peta = { map, sumber };
