import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Only VITE_-prefixed variables reach the browser; the repo root holds .env.local.
  envDir: '../..',
  server: { port: 5173, strictPort: true },
});
