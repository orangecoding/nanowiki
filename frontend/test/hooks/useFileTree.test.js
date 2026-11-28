/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { renderHook, act } from '@testing-library/react';
import { vi, it, expect, beforeEach } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.doMock('../../src/api.js', () => ({
    getFiles: vi.fn().mockResolvedValue([{ type: 'file', name: 'readme.md', path: 'readme.md' }]),
    createEntry: vi.fn().mockResolvedValue({}),
    deleteEntry: vi.fn().mockResolvedValue(null),
    renameEntry: vi.fn().mockResolvedValue({}),
  }));
});

it('loads file tree on mount', async () => {
  const { useFileTree } = await import('../../src/hooks/useFileTree.js');
  const { result } = renderHook(() => useFileTree());
  await act(async () => {});
  expect(result.current.tree[0].name).toBe('readme.md');
});

it('coalesces a burst of refreshes into one follow-up request', async () => {
  const api = await import('../../src/api.js');
  const pending = [];
  api.getFiles.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
  const { useFileTree } = await import('../../src/hooks/useFileTree.js');
  const { result } = renderHook(() => useFileTree());

  // Mount fetch is in flight, now a watcher burst arrives
  let burst;
  act(() => {
    burst = Promise.all(Array.from({ length: 50 }, () => result.current.refresh()));
  });
  expect(api.getFiles).toHaveBeenCalledTimes(1);

  await act(async () => pending[0]([{ type: 'file', name: 'old.md', path: 'old.md' }]));
  expect(api.getFiles).toHaveBeenCalledTimes(2);

  await act(async () => pending[1]([{ type: 'file', name: 'new.md', path: 'new.md' }]));
  await act(() => burst);
  expect(api.getFiles).toHaveBeenCalledTimes(2);
  expect(result.current.tree[0].name).toBe('new.md');
});
