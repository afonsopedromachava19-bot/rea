import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:3001';

// The preview proxy reaches the dev server with `<port>-<sandbox id>.<domain>` as
// the Host header, and the sandbox id rotates. Only in preview mode do we allow the
// whole sandbox domain; otherwise the dev server keeps Vite's default protection.
const previewMode = process.env.BASE44_PREVIEW_MODE === '1';
const sandboxDomain = process.env.BASE44_SANDBOX_HOST_DOMAIN;
const allowedHosts = previewMode && sandboxDomain ? [`.${sandboxDomain}`] : [];

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
    },
  },
});
