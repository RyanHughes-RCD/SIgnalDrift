import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// GitHub Pages serves the site from /<repo-name>/. Override with BASE_PATH if the repo is renamed.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/SIgnalDrift/',
  plugins: [preact()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
} as any);
