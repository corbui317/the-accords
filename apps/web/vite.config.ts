import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The dev server sends API calls to the app server (compose.dev.yaml sets API_URL). The Host
  // header is passed on as the browser sent it, so the server's same-origin check still matches.
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: process.env.API_URL ?? 'http://localhost:8080', changeOrigin: false },
    },
  },
});
