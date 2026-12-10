import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const contractsDir = fileURLToPath(new URL('../../../shared/contracts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  // El backend servirá la compilación en /tv (ADR-009).
  base: '/tv/',
  // MapLibre trae su propio worker: el preempaquetado de Vite lo rompe (VT-04).
  optimizeDeps: { exclude: ['maplibre-gl'] },
  resolve: {
    alias: { '@contracts': contractsDir },
  },
  server: {
    // En desarrollo se redirige al backend: mismo origen, sin CORS (ADR-009).
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
    fs: {
      // Permite a Vite leer shared/contracts, que está fuera de esta carpeta.
      allow: ['.', contractsDir],
    },
  },
});
