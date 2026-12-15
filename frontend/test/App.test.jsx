/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { vi, it, expect } from 'vitest';

vi.mock('../src/api.js', () => ({
  getFiles: vi.fn().mockResolvedValue([]),
  searchFiles: vi.fn().mockResolvedValue([]),
  getContent: vi.fn().mockResolvedValue(''),
  saveContent: vi.fn().mockResolvedValue({}),
  uploadImage: vi.fn().mockResolvedValue({ urlPath: '' }),
  getVersion: vi.fn().mockResolvedValue('0.0.0'),
  getSettings: vi.fn().mockResolvedValue({
    login: { enabled: false },
    mcp: { enabled: false, tools: [] },
    passkeys: [],
    currentPasskeyId: null,
    rpId: 'localhost',
  }),
}));

vi.mock('../src/hooks/useWebSocket.js', () => ({
  useWebSocket: vi.fn(),
}));

it('renders without crashing', async () => {
  const { default: App } = await import('../src/App.jsx');
  render(<App />);
  expect(screen.getAllByText('Nano').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Wiki').length).toBeGreaterThan(0);
});

it('opens the settings page from the sidebar', async () => {
  const { default: App } = await import('../src/App.jsx');
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument();
  expect(await screen.findByRole('switch', { name: 'MCP server' })).toBeInTheDocument();
});
