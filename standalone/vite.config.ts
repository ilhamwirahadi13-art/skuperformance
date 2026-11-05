import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

// Build: bunx vite build -c standalone/vite.config.ts  → public/downloads/provio-scope.html
export default defineConfig({
  root: __dirname,
  envDir: path.resolve(__dirname, '..'),
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { '@': path.resolve(__dirname, '../src') } },
  worker: { format: 'es' },
  build: { outDir: path.resolve(__dirname, '../dist-standalone'), emptyOutDir: true },
});
