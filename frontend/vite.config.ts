import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const LARAGON_ORIGIN =
  process.env.VITE_LARAGON_ORIGIN?.trim() || 'http://127.0.0.1';
const LARAGON_API_TARGET =
  process.env.VITE_LARAGON_URL?.trim() || `${LARAGON_ORIGIN}/KM100_Student_Qr`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          xlsx: ['xlsx'],
          qr: ['qrcode', 'jsqr'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/KM100_Student_Qr/api': {
        target: LARAGON_ORIGIN,
        changeOrigin: true,
      },
      '/api': {
        target: LARAGON_API_TARGET,
        changeOrigin: true,
      },
    },
  },
});
