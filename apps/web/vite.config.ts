import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

// Workspace packages resolve to their TypeScript sources through the custom
// "@atlas365/source" export condition (see packages/*/package.json).
export default defineConfig({
  plugins: [react()],
  resolve: {
    conditions: ['@atlas365/source', ...defaultClientConditions],
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    // The main chunk holds React, Fluent UI, the Markdown pipeline and Zod; settings pages and MSAL are split off.
    chunkSizeWarningLimit: 1700,
  },
});
