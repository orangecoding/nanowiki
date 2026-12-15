/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { renderHook, act } from '@testing-library/react';
import { vi, it, expect, beforeEach } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.doMock('../../src/api.js', () => ({
    getContent: vi.fn().mockResolvedValue('# Hello'),
    saveContent: vi.fn().mockResolvedValue({}),
  }));
});

it('loads content when filePath is set', async () => {
  const { useEditor } = await import('../../src/hooks/useEditor.js');
  const { result } = renderHook(() => useEditor('readme.md'));
  await act(async () => {});
  expect(result.current.content).toBe('# Hello');
  expect(result.current.dirty).toBe(false);
});

it('marks dirty when content changes', async () => {
  const { useEditor } = await import('../../src/hooks/useEditor.js');
  const { result } = renderHook(() => useEditor('readme.md'));
  await act(async () => {});
  act(() => result.current.setContent('# Changed'));
  expect(result.current.dirty).toBe(true);
});

async function withFiles(files) {
  const saves = [];
  vi.doMock('../../src/api.js', () => ({
    getContent: vi.fn((p) => Promise.resolve(files[p])),
    saveContent: vi.fn((p, c) => {
      saves.push([p, c]);
      files[p] = c;
      return Promise.resolve({});
    }),
  }));
  const { useEditor } = await import('../../src/hooks/useEditor.js');
  return { useEditor, saves };
}

const settle = (ms = 600) => act(() => new Promise((r) => setTimeout(r, ms)));

it('deletes a removed image only after the next note was left as well', async () => {
  const files = { 'a.md': '![x](/files/My%20Notes/a%20b.png)', 'b.md': 'b', 'c.md': 'c' };
  const { useEditor } = await withFiles(files);
  const onImageDelete = vi.fn();
  const { result, rerender } = renderHook(({ path }) => useEditor(path, { onImageDelete }), {
    initialProps: { path: 'a.md' },
  });
  await settle(0);
  act(() => result.current.setContent('no image any more'));
  await settle();
  rerender({ path: 'b.md' });
  await settle();
  // It may still be pasted into b.md
  expect(onImageDelete).not.toHaveBeenCalled();
  rerender({ path: 'c.md' });
  await settle(0);
  expect(onImageDelete).toHaveBeenCalledWith('/files/My Notes/a b.png');
});

it('keeps an image that came back before the note was left', async () => {
  const files = { 'a.md': '![x](/files/pic.png)', 'b.md': 'b', 'c.md': 'c' };
  const { useEditor } = await withFiles(files);
  const onImageDelete = vi.fn();
  const { result, rerender } = renderHook(({ path }) => useEditor(path, { onImageDelete }), {
    initialProps: { path: 'a.md' },
  });
  await settle(0);
  act(() => result.current.setContent('cut'));
  await settle();
  act(() => result.current.setContent('pasted ![x](/files/pic.png)'));
  await settle();
  rerender({ path: 'b.md' });
  await settle(0);
  rerender({ path: 'c.md' });
  await settle(0);
  expect(onImageDelete).not.toHaveBeenCalled();
});

it('treats encoded and plain spellings of an image URL as the same image', async () => {
  const files = { 'a.md': '![x](/files/Gr%C3%B6%C3%9Fe.png)', 'b.md': 'b', 'c.md': 'c' };
  const { useEditor } = await withFiles(files);
  const onImageDelete = vi.fn();
  const { result, rerender } = renderHook(({ path }) => useEditor(path, { onImageDelete }), {
    initialProps: { path: 'a.md' },
  });
  await settle(0);
  act(() => result.current.setContent('![x](/files/Größe.png)'));
  await settle();
  rerender({ path: 'b.md' });
  await settle(0);
  rerender({ path: 'c.md' });
  await settle(0);
  expect(onImageDelete).not.toHaveBeenCalled();
});

it('ignores a load that finishes after another note was opened', async () => {
  let finishA;
  vi.doMock('../../src/api.js', () => ({
    getContent: vi.fn((p) => (p === 'a.md' ? new Promise((r) => (finishA = r)) : Promise.resolve('# B'))),
    saveContent: vi.fn().mockResolvedValue({}),
  }));
  const { useEditor } = await import('../../src/hooks/useEditor.js');
  const { result, rerender } = renderHook(({ path }) => useEditor(path), { initialProps: { path: 'a.md' } });
  rerender({ path: 'b.md' });
  await settle(0);
  await act(async () => finishA('# A'));
  expect(result.current.content).toBe('# B');
});

it('re-saves a dirty page after signing in', async () => {
  vi.useFakeTimers();
  const saveContent = vi
    .fn()
    .mockRejectedValueOnce(Object.assign(new Error('Login required'), { status: 401 }))
    .mockResolvedValue({});
  vi.doMock('../../src/api.js', () => ({ getContent: vi.fn().mockResolvedValue('# Hello'), saveContent }));
  const { useEditor } = await import('../../src/hooks/useEditor.js');
  const { result } = renderHook(() => useEditor('readme.md', { onError: () => {} }));
  await act(async () => {});
  act(() => result.current.setContent('# Changed'));
  await act(async () => {
    vi.advanceTimersByTime(500);
  });
  expect(saveContent).toHaveBeenCalledTimes(1);
  expect(result.current.dirty).toBe(true);
  await act(async () => {
    window.dispatchEvent(new Event('nanowiki:signed-in'));
    vi.advanceTimersByTime(500);
  });
  expect(saveContent).toHaveBeenCalledTimes(2);
  expect(saveContent).toHaveBeenLastCalledWith('readme.md', '# Changed');
  vi.useRealTimers();
});
