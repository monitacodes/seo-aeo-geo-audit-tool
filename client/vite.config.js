import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: React on 5173 proxies /api to Express on 4000.
// GitHub Pages build: VITE_BASE=/seo-aeo-geo-audit-tool/ npm run build:pages
// Without a reachable API the app runs standalone: sample audit, paste-HTML
// audits in the browser, history in localStorage.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || '/',
  server: { port: 5173, fs: { allow: ['..'] }, proxy: { '/api': 'http://localhost:4000' } }
});
