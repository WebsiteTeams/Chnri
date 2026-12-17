import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// An unknown address must be able to answer 404 and still show the app's "not found"
// page. Static hosts serve 404.html for that, so it is a copy of the app's own
// entry page (hosting setup: client/vercel.json, docs/deploy/).
const notFoundPage = () => {
  let out = '';
  return {
    name: 'not-found-page',
    apply: 'build',
    configResolved(config) { out = resolve(config.root, config.build.outDir); },
    closeBundle() { copyFileSync(join(out, 'index.html'), join(out, '404.html')); },
  };
};

export default defineConfig({
  plugins: [react(), notFoundPage()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:5001', changeOrigin: true },
      '/uploads': { target: 'http://localhost:5001', changeOrigin: true },
    },
  },
});
