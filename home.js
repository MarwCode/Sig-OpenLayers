import './style.css';

const KELAS = { Tinggi: '#1a9850', Sedang: '#f39c12', Rendah: '#d73027' };

async function ambil(url) {
  const res = await fetch(url);
  return res.json();
}

async function tampilkanRingkasan() {
  const [point, polyline, polygon, analisis] = await Promise.all([
    ambil('data/point.json'), ambil('data/polyline.json'),
    ambil('data/polygon.json'), ambil('data/analisis.json'),
  ]);

  const jumlahFoto = point.features.reduce((n, f) => n + (f.properties.foto || []).length, 0);
  document.getElementById('st-titik').textContent = point.features.length;
  document.getElementById('st-jalur').textContent = polyline.features.length;
  document.getElementById('st-kawasan').textContent = polygon.features.length;
  document.getElementById('st-foto').textContent = jumlahFoto;

  const perKategori = {};
  point.features.forEach((f) => {
    const k = f.properties.kategori;
    perKategori[k] = (perKategori[k] || 0) + 1;
  });
  document.getElementById('rincian-kategori').innerHTML = Object.entries(perKategori)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `<span>${k} <b>${n}</b></span>`).join('');

  const kondisi = { Baik: 0, Cukup: 0, Buruk: 0 };
  point.features.forEach((f) => { if (f.properties.kondisi in kondisi) kondisi[f.properties.kondisi] += 1; });
  document.getElementById('rincian-kondisi').innerHTML = Object.entries(kondisi)
    .map(([k, n]) => `<span>${k} <b>${n}</b></span>`).join('');

  const tbody = document.querySelector('#tabel-wi tbody');
  tbody.innerHTML = analisis.features.map((f) => {
    const p = f.properties;
    return `<tr><td>${p.kode_kawasan}</td><td>${p.nama_kawasan}</td><td>${p.jumlah_fasilitas}</td>
      <td>${p.jumlah_kondisi_buruk}</td>
      <td><b>${p.nilai_wi.toLocaleString('id-ID')}</b></td>
      <td><span class="chip" style="background:${KELAS[p.kelas]}">${p.kelas}</span></td></tr>`;
  }).join('');
}

tampilkanRingkasan().catch((err) => console.error(err));
