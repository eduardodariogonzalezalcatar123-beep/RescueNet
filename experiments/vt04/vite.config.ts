import { defineConfig } from 'vite';

export default defineConfig({
  // MapLibre 6 carga su worker con una URL relativa a su propio módulo. Si Vite lo
  // pre-empaqueta (node_modules/.vite), esa URL deja de existir: "Worker failed to load".
  optimizeDeps: { exclude: ['maplibre-gl'] },
});
