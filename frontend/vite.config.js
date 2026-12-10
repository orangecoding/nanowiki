/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // Read PORT from the project root .env (parent of frontend/)
  const env = loadEnv(mode, fileURLToPath(new URL('..', import.meta.url)), '');
  const port = env.PORT ?? 3001;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': `http://localhost:${port}`,
        '/files': `http://localhost:${port}`,
        '/ws': { target: `ws://localhost:${port}`, ws: true },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './frontend/test/setup.js',
      include: ['frontend/test/**/*.{test,spec}.{js,jsx}', 'frontend/src/**/*.{test,spec}.{js,jsx}'],
    },
  };
});
