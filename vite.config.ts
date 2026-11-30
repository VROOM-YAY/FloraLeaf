import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the production build loads from the desktop app's own origin.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5183, strictPort: true },
  build: { outDir: 'dist', target: 'es2022', chunkSizeWarningLimit: 2000 },
});
