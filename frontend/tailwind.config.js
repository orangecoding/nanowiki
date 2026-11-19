/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default {
  content: [join(__dirname, 'index.html'), join(__dirname, 'src/**/*.{js,jsx}')],
  theme: {
    extend: {
      colors: {
        base: '#ffffff',
        surface: '#f8f7f4',
        elevated: '#ffffff',
        'wiki-border': '#ebe9e4',
        'wiki-border-bright': '#dcd9d2',
        accent: '#c13827',
        'accent-dim': '#a32d1f',
        'wiki-text': '#33322e',
        'wiki-muted': '#6b6963',
        'wiki-faint': '#75736c',
        success: '#0f7a55',
        warning: '#b45309',
        error: '#b42318',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Fira Code"', 'monospace'],
      },
    },
  },
  plugins: [],
};
