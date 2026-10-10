import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const target = process.env.ORCHESTRA_DAEMON ?? 'http://localhost:7777';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/ws': { target: target.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});
