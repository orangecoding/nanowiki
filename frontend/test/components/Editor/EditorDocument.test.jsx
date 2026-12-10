/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { render, act } from '@testing-library/react';
import { vi, it, expect, beforeEach } from 'vitest';

const files = {};
const saves = [];
vi.mock('../../../src/api.js', () => ({
  getContent: vi.fn((p) => Promise.resolve(files[p])),
  saveContent: vi.fn((p, c) => {
    saves.push([p, c]);
    files[p] = c;
    return Promise.resolve({});
  }),
  getLlmConfig: vi.fn(() => Promise.resolve({ enabled: false })),
  rewriteWithLlm: vi.fn(),
  searchFiles: vi.fn(() => Promise.resolve([])),
  getFiles: vi.fn(() => Promise.resolve([])),
}));

const { useEditor } = await import('../../../src/hooks/useEditor.js');
const { Editor } = await import('../../../src/components/Editor/Editor.jsx');

// Wired the way App.jsx wires them
function Page({ path, onImageDelete, onImageDrop = () => Promise.resolve(), onImageDetached }) {
  const { content, setContent } = useEditor(path, { onImageDelete });
  return (
    <Editor
      filePath={path}
      content={content}
      onChange={setContent}
      onImageDrop={onImageDrop}
      onImageDetached={onImageDetached}
    />
  );
}

// ProseMirror needs layout to resolve drop coordinates, which jsdom lacks, so call the drop handler directly
function dropImage(pos, name = 'shot.png') {
  const { view } = editor();
  view.posAtCoords = () => ({ pos, inside: -1 });
  const file = new File(['x'], name, { type: 'image/png' });
  const event = { clientX: 1, clientY: 1, preventDefault() {}, dataTransfer: { files: [file], getData: () => '' } };
  act(() => view.someProp('handleDrop', (handle) => handle(view, event)));
}

const wait = async (ms) => {
  for (let t = 0; t < ms; t += 25) await act(() => new Promise((r) => setTimeout(r, 25)));
};
const editor = () => document.querySelector('.ProseMirror').editor;

beforeEach(() => {
  saves.length = 0;
  for (const key of Object.keys(files)) delete files[key];
});

it('opening a note does not save it', async () => {
  files['a.md'] = '# A\n\nhello';
  render(<Page path="a.md" />);
  await wait(800);
  expect(saves).toEqual([]);
});

it('undo after switching notes never brings back the previous note', async () => {
  files['a.md'] = '# Note A\n\nalpha';
  files['b.md'] = '# Note B\n\n![b](/files/b.png)\n\nbeta';
  const onImageDelete = vi.fn();
  const { rerender } = render(<Page path="a.md" onImageDelete={onImageDelete} />);
  await wait(300);
  rerender(<Page path="b.md" onImageDelete={onImageDelete} />);
  await wait(300);
  act(() => editor().chain().focus('end').insertContent(' edit').run());
  await wait(700);
  act(() => editor().commands.undo());
  act(() => editor().commands.undo());
  act(() => editor().commands.undo());
  await wait(700);
  const md = editor().storage.markdown.getMarkdown();
  expect(md).toContain('Note B');
  expect(md).not.toContain('Note A');
  expect(files['b.md']).toContain('Note B');
  expect(files['b.md']).toContain('/files/b.png');
});

it('keeps the block after an image on its own line', async () => {
  files['p.md'] = '![pic](/files/notes/pic.png)\n\n## Heading\n\ntext';
  render(<Page path="p.md" />);
  await wait(300);
  const md = editor().storage.markdown.getMarkdown();
  expect(md).toBe('![pic](/files/notes/pic.png)\n\n## Heading\n\ntext');
});

it('writes image sources with spaces so they still parse as images', async () => {
  files['s.md'] = 'x';
  render(<Page path="s.md" />);
  await wait(300);
  act(() => editor().commands.setContent('<img src="/files/My Notes/a (1).png">'));
  const md = editor().storage.markdown.getMarkdown();
  expect(md).toBe('![](/files/My%20Notes/a%20%281%29.png)');
  act(() => editor().commands.setContent(md));
  expect(editor().getJSON().content[0]).toMatchObject({
    type: 'image',
    attrs: { src: '/files/My%20Notes/a%20%281%29.png' },
  });
});

it('drops an image where it was dropped, leaving the selected text alone', async () => {
  files['d.md'] = 'keep this important text';
  const upload = Promise.resolve({ urlPath: '/files/shot.png' });
  render(<Page path="d.md" onImageDrop={() => upload} />);
  await wait(300);
  act(() => editor().commands.setTextSelection({ from: 6, to: 20 }));
  dropImage(editor().state.doc.content.size - 1);
  await wait(50);
  const md = editor().storage.markdown.getMarkdown();
  expect(md).toContain('keep this important text');
  expect(md).toContain('![shot](/files/shot.png)');
});

it('hands a late upload to the note it was dropped on instead of the one open now', async () => {
  files['a.md'] = 'note a';
  files['b.md'] = 'note b';
  let finish;
  const onImageDrop = () => new Promise((resolve) => (finish = resolve));
  const onImageDetached = vi.fn();
  const { rerender } = render(<Page path="a.md" onImageDrop={onImageDrop} onImageDetached={onImageDetached} />);
  await wait(300);
  dropImage(1);
  rerender(<Page path="b.md" onImageDrop={onImageDrop} onImageDetached={onImageDetached} />);
  await wait(300);
  await act(async () => finish({ urlPath: '/files/shot.png' }));
  expect(onImageDetached).toHaveBeenCalledWith('a.md', { src: '/files/shot.png', alt: 'shot' });
  expect(editor().storage.markdown.getMarkdown()).toBe('note b');
});
