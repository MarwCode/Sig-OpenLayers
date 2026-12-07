# -*- coding: utf-8 -*-
"""
Pengolahan data survei walkability -> GeoJSON siap pakai di WebGIS.

Masukan  : data_mentah/survey_avenza.json   (ekspor Avenza Maps, 56 titik)
           data_mentah/skor_walkability.csv (skor 9 parameter per kawasan)
           data_mentah/foto_asli/           (foto survei)
Keluaran : public/data/point.json      a. data point   (fasilitas pejalan kaki)
           public/data/polyline.json   b. data polyline (jalur pedestrian)
           public/data/polygon.json    c. data polygon  (kawasan pedestrian)
           public/data/analisis.json   d. data hasil analisis (walkability index)
           public/foto/                foto dengan nama file yang rapi

Jalankan dari folder proyek:
    pip install shapely pyproj
    python tools/olah_data.py
"""
import csv, json, re, shutil, unicodedata
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Point, LineString, mapping, shape
from shapely.ops import unary_union
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
MENTAH = ROOT / 'data_mentah'
OUT = ROOT / 'public' / 'data'
FOTO_OUT = ROOT / 'public' / 'foto'

# WGS 84 <-> UTM zona 47N (meter) untuk hitung panjang, luas, dan buffer
_utm = Transformer.from_crs('EPSG:4326', 'EPSG:32647', always_xy=True)
_wgs = Transformer.from_crs('EPSG:32647', 'EPSG:4326', always_xy=True)
ke_utm = lambda xy: np.column_stack(_utm.transform(xy[:, 0], xy[:, 1]))
ke_wgs = lambda xy: np.column_stack(_wgs.transform(xy[:, 0], xy[:, 1]))


def transform(fungsi, geom):
    return shapely.transform(geom, fungsi)

BUFFER_KAWASAN_M = 20      # kawasan = koridor 20 m di kiri-kanan jalur (jalan + trotoar)
TOLERANSI_JALUR_M = 12     # perapian garis (titik zebra cross zig-zag antar sisi jalan)

KAWASAN = {
    'K1': dict(nama='Kawasan Rumbai (sekitar PCR)', jalur='J1', nama_jalur='Jalur Halte Makam sampai Zebra Cross Dakwah'),
    'K2': dict(nama='Kawasan Simpang Sembilang', jalur='J2', nama_jalur='Jalur Simpang 4 Sembilang'),
    'K3': dict(nama='Koridor Jalan Jenderal Sudirman', jalur='J3', nama_jalur='Jalur Trotoar Jl. Jenderal Sudirman'),
    'K4': dict(nama='Kawasan Putri Kaca Mayang dan MAN 2', jalur='J4', nama_jalur='Jalur Taman Kota, MAN 2, dan Aryaduta'),
    'K5': dict(nama='Kawasan Masjid Agung dan RSUD', jalur='J5', nama_jalur='Jalur Masjid Agung, RSUD, SDIT, dan SMPN 1'),
}

PARAMETER = [
    ('p1', 'Konflik jalur pejalan kaki dengan moda lain', 15),
    ('p2', 'Ketersediaan jalur pejalan kaki', 25),
    ('p3', 'Ketersediaan penyeberangan', 10),
    ('p4', 'Keselamatan penyeberangan', 10),
    ('p5', 'Perilaku pengendara', 5),
    ('p6', 'Fasilitas pendukung (amenitas)', 10),
    ('p7', 'Infrastruktur penyandang disabilitas', 10),
    ('p8', 'Hambatan pada jalur', 10),
    ('p9', 'Keamanan dari kejahatan', 5),
]
KELAS = [  # (kelas, batas bawah, batas atas, kategori GWI, warna)
    ('Tinggi', 70.0001, 100, 'Highly walkable', '#1a9850'),
    ('Sedang', 50, 70, 'Waiting to walk', '#f39c12'),
    ('Rendah', 0, 49.9999, 'Not walkable', '#d73027'),
]

# Titik yang namanya tidak menunjukkan jenis fasilitas, dikoreksi berdasarkan foto survei
KOREKSI_FOTO = {
    'Simpang 4 sembilang 1': ('Zebra cross', 'Kategori dari foto: zebra cross di Simpang 4 Sembilang'),
    'Simpang 4 sembilang 2': ('Zebra cross', 'Kategori dari foto: zebra cross di Simpang 4 Sembilang'),
    'Masjid istiqamah': ('Zebra cross', 'Kategori dari foto: zebra cross depan Masjid Istiqamah'),
    'Sudirman ke jembatan letton baru': ('Zebra cross', 'Kategori dari foto: zebra cross ruas menuju jembatan'),
    'Tanda tempat 2': ('Trotoar', 'Kategori dari foto: trotoar dekat Patung Zapin'),
}


# Foto yang dijadikan foto utama (tampil pertama) karena paling mewakili kondisinya
FOTO_UTAMA = {
    'Tr sdit bpmaa': 'Tr sdit bpmaa (1).jpg',   # memperlihatkan lubang saluran terbuka
}


# Kondisi fasilitas per titik berdasarkan foto survei (Baik / Cukup / Buruk)
KONDISI = {
    'Ht makam': ('Cukup', 'Halte sederhana, atap dan bangku beton ada'),
    'Tr pcr': ('Baik', 'Paving rapi, terpisah dari jalan oleh kanstin dan jalur hijau'),
    'Zc simpang 4 rumbai': ('Buruk', 'Marka sangat pudar'),
    'Zc ppg': ('Cukup', 'Marka mulai pudar'),
    'Zc dakwah': ('Baik', 'Marka jelas'),
    'Zc Kemensos': ('Baik', 'Marka jelas, ada rambu penyeberangan'),
    'Simpang 4 sembilang 2': ('Buruk', 'Marka hampir hilang'),
    'Simpang 4 sembilang 1': ('Buruk', 'Marka hampir hilang'),
    'Masjid istiqamah': ('Buruk', 'Marka hampir hilang'),
    'Sudirman ke jembatan letton baru': ('Buruk', 'Marka pudar'),
    'Halte mp': ('Baik', 'Halte permanen beratap dengan pagar'),
    'Trotoal mp': ('Cukup', 'Ada ubin pemandu, tetapi ubin retak dan berlubang'),
    'Jembatan penyebrangan rameyana': ('Baik', 'JPO beratap dan berfungsi'),
    'Halte depan telkom': ('Baik', 'Halte beratap dengan bangku, trotoar lebar'),
    'Trotoar depan bumi putra': ('Buruk', 'Permukaan rusak dan dipakai parkir motor'),
    'Halte kantor pos indo': ('Cukup', 'Halte ada, trotoar di depannya retak'),
    'Zebra cross depan kntor pos': ('Cukup', 'Marka sebagian pudar'),
    'Trotoar Kantor wilayah kementerian hukum': ('Baik', 'Trotoar rapi dengan jalur hijau'),
    'Zebra cross kemenkum': ('Buruk', 'Marka pudar dan aspal rusak'),
    'Trotoar sudirman': ('Cukup', 'Ada ubin pemandu dan bangku, tetapi ada pohon di tengah jalur'),
    'Trotoar kejaksaan tinggi riau': ('Baik', 'Trotoar lebar dengan ubin pemandu'),
    'Zb kejaksaan tinggi riau 1': ('Baik', 'Marka jelas'),
    'Zb kejaksaan tinggi 2': ('Baik', 'Marka jelas'),
    'Zb rumah sakit Bhayangkara': ('Baik', 'Marka jelas'),
    'Trotoar rm bhayangkara': ('Baik', 'Trotoar lebar dengan ubin pemandu dan bangku'),
    'Zb rm bhayangkara 2': ('Baik', 'Marka jelas, ada lampu lalu lintas'),
    'Halte Smartfren': ('Baik', 'Halte beratap dengan ubin pemandu'),
    'Zc taman kota': ('Baik', 'Marka jelas'),
    'Zc putri kaca mayang': ('Baik', 'Marka jelas'),
    'Zc dekat kaca mayang': ('Buruk', 'Marka hampir hilang'),
    'Zc dekat kuburan': ('Buruk', 'Marka hampir hilang'),
    'Zc man 2': ('Cukup', 'Marka mulai pudar'),
    'Trotoar depan man2': ('Cukup', 'Trotoar beton, ada pohon di jalur'),
    'Halte man 2': ('Cukup', 'Halte beratap, banyak coretan'),
    'Zc man 2 kanan': ('Cukup', 'Foto hanya memperlihatkan trotoar di sekitar penyeberangan'),
    'Zc aryaduta': ('Cukup', 'Satu sisi marka jelas, sisi lain pudar'),
    'Trotoar arya': ('Cukup', 'Trotoar beton masih bisa dilalui, tetapi tepi kanstin rusak'),
    'Zc LP merah': ('Baik', 'Marka jelas, ada lampu lalu lintas'),
    'Zc patung': ('Baik', 'Marka jelas, ada lampu lalu lintas'),
    'Zc patung 2': ('Baik', 'Marka jelas'),
    'Tanda tempat 2': ('Cukup', 'Trotoar paving, ada pohon di tengah jalur'),
    'Zc RS ay 1': ('Buruk', 'Marka pudar dan terhalang mobil parkir'),
    'Tr masjid agung': ('Cukup', 'Ada lampu dan bangku, tetapi paving rusak'),
    'Zc RS ay 2': ('Baik', 'Marka jelas, ada pedagang di dekatnya'),
    'HT mj agung 1': ('Cukup', 'Halte beratap, banyak coretan'),
    'HT RSUD ay': ('Cukup', 'Halte beratap, kurang terawat'),
    'HT sdit bpmaa': ('Cukup', 'Halte beratap, kurang terawat'),
    'Zc sdit bpma': ('Baik', 'Marka jelas'),
    'Zc sdit bpmaa 2': ('Baik', 'Marka jelas'),
    'Tr sdit bpmaa': ('Buruk', 'Trotoar rusak dengan lubang saluran terbuka'),
    'Zc simpang 4': ('Buruk', 'Marka pudar'),
    'Zc simpang 4 2': ('Buruk', 'Marka pudar dan terhalang barrier'),
    'Zc simpang 4 3': ('Buruk', 'Marka hampir hilang'),
    'HT SPM 5': ('Baik', 'Halte beratap di trotoar paving'),
    'Zc spmn 5': ('Baik', 'Marka jelas'),
    'Zc SMPN 1': ('Cukup', 'Marka terlihat sebagian'),
}


def kategori_dari_nama(nama):
    n = nama.lower().strip()
    if n.startswith(('halte', 'ht ')):
        return 'Halte'
    if n.startswith(('zc', 'zb', 'zebra')):
        return 'Zebra cross'
    if n.startswith('jembatan penyeb'):
        return 'Jembatan penyeberangan'
    if n.startswith('tr'):
        return 'Trotoar'
    return 'Lainnya'


def kawasan_awal(lon, lat):
    """Pengelompokan awal titik ke kawasan (sebelum polygon tersedia)."""
    if lat > 0.565:
        return 'K1'
    if lat > 0.55:
        return 'K2'
    if lon < 101.4480 and lat > 0.5135:
        return 'K3'
    if lat < 0.5185:
        return 'K4'
    return 'K5'


def slug(teks):
    t = unicodedata.normalize('NFKD', teks).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', t).strip('-')


def bulat(geom, n=7):
    def r(x):
        if isinstance(x, (list, tuple)):
            return [r(i) for i in x]
        return round(x, n)
    g = mapping(geom)
    return {'type': g['type'], 'coordinates': r(g['coordinates'])}


def fc(features, **meta):
    d = {'type': 'FeatureCollection'}
    d.update(meta)
    d['features'] = features
    return d


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    if FOTO_OUT.exists():
        shutil.rmtree(FOTO_OUT)
    FOTO_OUT.mkdir(parents=True)

    raw = json.load(open(MENTAH / 'survey_avenza.json', encoding='utf-8'))

    # ---------------------------------------------------------------- a. titik
    titik = []
    nama_terpakai = {}
    for f in raw['features']:
        p = f['properties']
        lon, lat = f['geometry']['coordinates'][:2]          # buang ketinggian
        nama = p['name'].strip()
        nama_terpakai[nama] = nama_terpakai.get(nama, 0) + 1
        foto_asli = re.findall(r'src="([^"]+)"', p.get('pdfmaps_photos') or '')
        if nama in FOTO_UTAMA and FOTO_UTAMA[nama] in foto_asli:
            foto_asli.remove(FOTO_UTAMA[nama])
            foto_asli.insert(0, FOTO_UTAMA[nama])
        kat = kategori_dari_nama(nama)
        catatan = ''
        sumber_kat = 'awalan nama titik'
        if nama in KOREKSI_FOTO:
            kat, catatan = KOREKSI_FOTO[nama]
            sumber_kat = 'verifikasi foto survei'
        titik.append(dict(nama=nama, lon=lon, lat=lat, waktu=p.get('timestamp', ''), kategori=kat,
                          sumber_kategori=sumber_kat, catatan=catatan, foto_asli=foto_asli,
                          kawasan=kawasan_awal(lon, lat)))
    titik.sort(key=lambda t: t['waktu'])

    # nama ganda diberi nomor urut (contoh: "Zc RS ay" ada dua)
    hit = {}
    for t in titik:
        if nama_terpakai[t['nama']] > 1:
            hit[t['nama']] = hit.get(t['nama'], 0) + 1
            t['nama_tampil'] = '%s %d' % (t['nama'], hit[t['nama']])
        else:
            t['nama_tampil'] = t['nama']

    # ---------------------------------------------------------------- b. jalur
    # Jalur = lintasan survei: titik dalam satu kawasan dihubungkan sesuai urutan
    # waktu perekaman (K1 diurutkan dari barat ke timur karena direkam pada dua waktu),
    # lalu dirapikan dengan toleransi 12 m.
    # Jika ada hasil digitasi jalan (data_mentah/jalur_digitasi.json), jalur memakai
    # digitasi tersebut agar mengikuti jalan.
    digitasi = {}
    berkas_digitasi = MENTAH / 'jalur_digitasi.json'
    if berkas_digitasi.exists():
        for f in json.load(open(berkas_digitasi, encoding='utf-8'))['features']:
            digitasi[f['properties']['kode_kawasan']] = (shape(f['geometry']), f['properties'].get('sumber', 'Digitasi'))
    jalur_utm, metode_jalur = {}, {}
    for K in KAWASAN:
        if K in digitasi:
            jalur_utm[K] = transform(ke_utm, digitasi[K][0])
            metode_jalur[K] = digitasi[K][1]
            continue
        tt = [t for t in titik if t['kawasan'] == K]
        tt.sort(key=(lambda t: t['lon']) if K == 'K1' else (lambda t: t['waktu']))
        garis = LineString([transform(ke_utm, Point(t['lon'], t['lat'])) for t in tt])
        jalur_utm[K] = garis.simplify(TOLERANSI_JALUR_M, preserve_topology=False)
        metode_jalur[K] = 'Garis penghubung titik survei sesuai urutan waktu (draf)'

    # ---------------------------------------------------------------- c. kawasan
    # Kawasan = buffer BUFFER_KAWASAN_M (20 m) dari jalur. Kawasan yang bertumpuk dipotong agar tidak
    # ada area yang masuk dua kawasan (K4 dipotong oleh K3).
    kawasan_utm = {K: g.buffer(BUFFER_KAWASAN_M, quad_segs=8) for K, g in jalur_utm.items()}
    urut = ['K3', 'K1', 'K2', 'K4', 'K5']
    sudah = None
    for K in urut:
        if sudah is not None:
            kawasan_utm[K] = kawasan_utm[K].difference(sudah)
        sudah = kawasan_utm[K] if sudah is None else unary_union([sudah, kawasan_utm[K]])

    # analisis titik dalam poligon -> kode kawasan final
    for t in titik:
        pt = transform(ke_utm, Point(t['lon'], t['lat']))
        isi = [K for K, g in kawasan_utm.items() if g.contains(pt)]
        if len(isi) != 1:
            raise SystemExit('Titik %s berada di %s kawasan' % (t['nama'], isi))
        t['kawasan'] = isi[0]

    # ---------------------------------------------------------------- foto
    for i, t in enumerate(titik, 1):
        t['id'] = i
        t['foto'] = []
        for j, fa in enumerate(t['foto_asli'], 1):
            src = MENTAH / 'foto_asli' / fa
            if not src.exists():
                print('  foto tidak ditemukan:', fa)
                continue
            nama_baru = 'p%02d-%s%s.jpg' % (i, slug(t['nama_tampil']), '' if j == 1 else '-%d' % j)
            shutil.copy2(src, FOTO_OUT / nama_baru)
            t['foto'].append('foto/' + nama_baru)

    # ---------------------------------------------------------------- tulis point.json
    fitur_titik = []
    for t in titik:
        fitur_titik.append({'type': 'Feature', 'id': t['id'],
            'geometry': {'type': 'Point', 'coordinates': [round(t['lon'], 7), round(t['lat'], 7)]},
            'properties': {'id': t['id'], 'nama': t['nama_tampil'], 'nama_asli': t['nama'],
                           'kategori': t['kategori'], 'sumber_kategori': t['sumber_kategori'],
                           'kode_kawasan': t['kawasan'], 'nama_kawasan': KAWASAN[t['kawasan']]['nama'],
                           'kondisi': KONDISI.get(t['nama_tampil'], ('Belum dinilai', ''))[0],
                           'keterangan_kondisi': KONDISI.get(t['nama_tampil'], ('', ''))[1],
                           'waktu_survei': t['waktu'], 'foto': t['foto'], 'foto_asli': t['foto_asli'],
                           'catatan': t['catatan']}})
    json.dump(fc(fitur_titik, name='point_fasilitas_pejalan_kaki'),
              open(OUT / 'point.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # ---------------------------------------------------------------- hitung per kawasan
    def jumlah(K, kat=None):
        return sum(1 for t in titik if t['kawasan'] == K and (kat is None or t['kategori'] == kat))

    # ---------------------------------------------------------------- tulis polyline.json
    fitur_jalur = []
    for i, (K, info) in enumerate(KAWASAN.items(), 1):
        g = jalur_utm[K]
        fitur_jalur.append({'type': 'Feature', 'id': i, 'geometry': bulat(transform(ke_wgs, g)),
            'properties': {'id': i, 'kode': info['jalur'], 'nama': info['nama_jalur'], 'kode_kawasan': K,
                           'nama_kawasan': info['nama'], 'panjang_m': round(g.length, 1),
                           'jumlah_titik_acuan': jumlah(K),
                           'metode': metode_jalur[K]}})
    json.dump(fc(fitur_jalur, name='polyline_jalur_pedestrian'),
              open(OUT / 'polyline.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # ---------------------------------------------------------------- tulis polygon.json
    kats = ['Zebra cross', 'Trotoar', 'Halte', 'Jembatan penyeberangan', 'Lainnya']
    fitur_kawasan = []
    for i, (K, info) in enumerate(KAWASAN.items(), 1):
        g = kawasan_utm[K]
        fitur_kawasan.append({'type': 'Feature', 'id': i, 'geometry': bulat(transform(ke_wgs, g)),
            'properties': {'id': i, 'kode': K, 'nama': info['nama'], 'kode_jalur': info['jalur'],
                           'luas_m2': round(g.area, 1), 'jumlah_fasilitas': jumlah(K),
                           'jumlah_zebra_cross': jumlah(K, 'Zebra cross'), 'jumlah_trotoar': jumlah(K, 'Trotoar'),
                           'jumlah_halte': jumlah(K, 'Halte'), 'jumlah_jpo': jumlah(K, 'Jembatan penyeberangan'),
                           'keterangan': 'Koridor %d m di kiri dan kanan jalur %s' % (BUFFER_KAWASAN_M, info['jalur'])}})
    json.dump(fc(fitur_kawasan, name='polygon_kawasan_pedestrian'),
              open(OUT / 'polygon.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # ---------------------------------------------------------------- d. analisis.json
    skor = {r['kode_kawasan']: r for r in csv.DictReader(open(MENTAH / 'skor_walkability.csv', encoding='utf-8'))}
    total_bobot = sum(b for _, _, b in PARAMETER)
    fitur_analisis = []
    for i, (K, info) in enumerate(KAWASAN.items(), 1):
        r = skor[K]
        s = {k: int(r[k]) for k, _, _ in PARAMETER}
        wi = round(sum(s[k] * b for k, _, b in PARAMETER) / total_bobot * 20, 1)
        kelas = next(k for k in KELAS if k[1] <= wi <= k[2])
        pjg = jalur_utm[K].length
        n_seberang = jumlah(K, 'Zebra cross') + jumlah(K, 'Jembatan penyeberangan')
        fitur_analisis.append({'type': 'Feature', 'id': i, 'geometry': bulat(transform(ke_wgs, kawasan_utm[K])),
            'properties': dict({'id': i, 'kode_kawasan': K, 'nama_kawasan': info['nama']}, **s, **{
                'nilai_wi': wi, 'kelas': kelas[0], 'kategori_gwi': kelas[3], 'warna': kelas[4],
                'jumlah_fasilitas': jumlah(K), 'jumlah_penyeberangan': n_seberang,
                'jumlah_halte': jumlah(K, 'Halte'), 'panjang_jalur_m': round(pjg, 1),
                'jumlah_kondisi_buruk': sum(1 for f in fitur_titik if f['properties']['kode_kawasan'] == K
                                            and f['properties']['kondisi'] == 'Buruk'),
                'penyeberangan_per_km': round(n_seberang / (pjg / 1000), 1),
                'halte_per_km': round(jumlah(K, 'Halte') / (pjg / 1000), 1),
                'catatan': r['catatan'],
                'status_skor': 'Draf dari foto survei; p5 dan p9 masih nilai netral (3), perlu penilaian lapangan'})})
    meta = {'name': 'analisis_walkability_index',
            'metode': 'WI = sum(bobot x skor) / sum(bobot) x 20; skor 1-5 per parameter',
            'parameter': [{'kode': k, 'nama': n, 'bobot': b} for k, n, b in PARAMETER],
            'kelas': [{'kelas': k, 'min': lo, 'max': hi, 'kategori_gwi': g, 'warna': w} for k, lo, hi, g, w in KELAS]}
    json.dump(fc(fitur_analisis, **meta), open(OUT / 'analisis.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # ---------------------------------------------------------------- ringkasan
    print('point.json    :', len(fitur_titik), 'titik')
    for k in kats:
        print('   %-24s %d' % (k, sum(1 for t in titik if t['kategori'] == k)))
    for k in ('Baik', 'Cukup', 'Buruk', 'Belum dinilai'):
        print('   kondisi %-15s %d' % (k, sum(1 for f in fitur_titik if f['properties']['kondisi'] == k)))
    print('polyline.json :', len(fitur_jalur), 'jalur')
    print('polygon.json  :', len(fitur_kawasan), 'kawasan')
    print('analisis.json :')
    for f in fitur_analisis:
        p = f['properties']
        print('   %s %-34s WI %5.1f  %-6s fasilitas %2d  jalur %6.0f m' % (
            p['kode_kawasan'], p['nama_kawasan'], p['nilai_wi'], p['kelas'], p['jumlah_fasilitas'], p['panjang_jalur_m']))
    print('foto          :', len(list(FOTO_OUT.iterdir())), 'berkas')


if __name__ == '__main__':
    main()
