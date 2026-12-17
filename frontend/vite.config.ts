import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const LARAGON_API_TARGET =
  process.env.VITE_LARAGON_URL?.trim() || 'http://127.0.0.1/km100-student-qr';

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
      '/api': {
        target: LARAGON_API_TARGET,
        changeOrigin: true,
      },
    },
  },
});
