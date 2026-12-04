import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { serviceWorker } from './src/pwa/serviceWorkerPlugin.js';

export default defineConfig({
  // serviceWorker(): writes dist/sw.js (this build's static files only; never /api) — docs/pwa.md.
  plugins: [react(), tailwindcss(), serviceWorker({ root: fileURLToPath(new URL('.', import.meta.url)) })],
  // Development: the web app calls /api on its own origin and Vite forwards it to the API, so the
  // session cookie stays first-party and no CORS is needed. Production serves both on one origin.
  // API_PROXY_TARGET overrides the API address (e.g. a second API on another port).
  server: {
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:4000' },
  },
  preview: {
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:4000' },
  },
});
