import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Only VITE_-prefixed variables reach the browser; the repo root holds .env.local.
  envDir: '../..',
  // The dev server sends API calls to the app server (compose.dev.yaml sets API_URL).
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:8080' },
  },
});
