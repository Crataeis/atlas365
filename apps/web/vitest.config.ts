import react from '@vitejs/plugin-react';
import { defineProject } from 'vitest/config';

const conditions = ['@atlas365/source', 'module', 'browser', 'development|production'];

export default defineProject({
  plugins: [react()],
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    name: 'web',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
