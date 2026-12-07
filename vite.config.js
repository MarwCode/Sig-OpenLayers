import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Dua halaman: Home (index.html) dan Peta (peta.html).
// Data GeoJSON, foto, dan ikon ada di folder public/ sehingga ikut tersalin saat build.
export default defineConfig({
  build: {
    sourcemap: true,
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL('./index.html', import.meta.url)),
        peta: fileURLToPath(new URL('./peta.html', import.meta.url)),
      },
    },
  },
});
