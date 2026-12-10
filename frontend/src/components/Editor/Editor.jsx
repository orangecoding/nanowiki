/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useEditor as useTiptap, EditorContent, ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from 'tiptap-markdown';
import Link from '@tiptap/extension-link';
import Strike from '@tiptap/extension-strike';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import { EditorState } from '@tiptap/pm/state';
import { useState, useEffect, useCallback, useRef, useMemo, startTransition } from 'react';
import { RawEditor } from './RawEditor.jsx';
import { ResizableImage } from './ResizableImage.js';
import { CodeBlockView } from './CodeBlockView.jsx';
import { BubbleToolbar } from './BubbleToolbar.jsx';
import { SlashMenu } from './SlashMenu.jsx';
import { TableControls } from './TableControls.jsx';
import { FileLinkPicker } from './FileLinkPicker.jsx';
import { AiRewritePopover, AiReviewBar } from './AiRewrite.jsx';
import { useAiRewrite } from './useAiRewrite.js';
import { SlashCommands, slashGroups } from './blocks.js';
import { Icon } from '../Icon.jsx';
import { SavePill } from '../SavePill.jsx';
import { MetaRail } from '../MetaRail.jsx';
import { Toast } from '../Toast.jsx';
import { titleFromPath } from '../../utils/fileLinks.js';

const lowlight = createLowlight(common);

// A fresh state with the same document and plugins drops the undo history
function resetHistory(editor) {
  const { state, view } = editor;
  view.updateState(EditorState.create({ doc: state.doc, selection: state.selection, plugins: state.plugins }));
}

const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
});

function Breadcrumb({ path }) {
  const segments = path.split('/');
  const last = segments.length - 1;
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {segments.map((seg, i) => (
        <span key={i} className="crumbs__part">
          {i > 0 && (
            <span className="crumbs__sep" aria-hidden="true">
              /
            </span>
          )}
          {i === last ? (
            <span className="crumbs__item crumbs__item--current">
              <Icon name="page" size={15} />
              {seg.replace(/\.md$/, '')}
            </span>
          ) : (
            <span className="crumbs__item">{seg}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

const HISTORY_REVISIONS = [
  { id: 0, label: 'Current version', meta: 'Auto-saved', ago: 'just now', current: true },
  { id: 1, label: 'Edited', meta: 'Added content', ago: '12 min ago', current: false },
  { id: 2, label: 'Edited', meta: 'Minor changes', ago: '1 hr ago', current: false },
  { id: 3, label: 'Created', meta: 'Initial version', ago: 'yesterday', current: false },
];

function HistoryPanel({ onClose }) {
  const revisions = HISTORY_REVISIONS;

  return (
    <div className="history">
      <div className="history__head">
        <div className="history__title">Version history</div>
        <div className="history__sub">{revisions.length} revisions · autosaved</div>
      </div>
      <div className="history__list">
        {revisions.map((r) => (
          <div key={r.id} className={`hrev${r.current ? ' hrev--now' : ''}`}>
            <div className="hrev__rail">
              <span className="hrev__dot" />
              <span className="hrev__line" />
            </div>
            <div className="hrev__body">
              <div className="hrev__when">
                {r.label} <span className="hrev__time">· {r.ago}</span>
              </div>
              <div className="hrev__meta">{r.meta}</div>
            </div>
            {!r.current && (
              <button className="hrev__restore" onClick={onClose}>
                Restore
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const EMPTY_TREE = [];

export function Editor({
  filePath,
  content,
  onChange,
  onImageDrop,
  onImageDetached,
  savedState,
  dirty,
  onNavigate,
  canvasRef: canvasRefProp,
  onShowSidebar,
}) {
  const [rawMode, setRawMode] = useState(false);
  const [rawValue, setRawValue] = useState(content);
  const [imgAlt, setImgAlt] = useState('');
  const [imgSrc, setImgSrc] = useState('');
  const [imageMenuVisible, setImageMenuVisible] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [picker, setPicker] = useState(null);
  const internalCanvasRef = useRef(null);
  const canvasRef = canvasRefProp || internalCanvasRef;

  const onImageDropRef = useRef(onImageDrop);
  useEffect(() => {
    onImageDropRef.current = onImageDrop;
  });
  const onImageDetachedRef = useRef(onImageDetached);
  useEffect(() => {
    onImageDetachedRef.current = onImageDetached;
  });
  const filePathRef = useRef(filePath);
  useEffect(() => {
    filePathRef.current = filePath;
  });
  const historyPath = useRef(filePath);
  const onNavigateRef = useRef(onNavigate);
  useEffect(() => {
    onNavigateRef.current = onNavigate;
  });
  const editorRef = useRef(null);

  const editor = useTiptap({
    extensions: [
      StarterKit.configure({ codeBlock: false, strike: false, link: false }),
      Markdown,
      Strike,
      Link.configure({
        openOnClick: false,
        isAllowedUri: (url, ctx) => {
          if (!url.includes(':')) return true;
          return ctx.defaultValidate(url);
        },
      }),
      ResizableImage,
      Table.configure({ resizable: false, renderWrapper: true }),
      TableRow,
      TableHeader,
      TableCell,
      CodeBlock.configure({ lowlight }),
      Placeholder.configure({
        placeholder: ({ node }) =>
          node.type.name === 'heading' ? 'Heading' : 'Type / for blocks, or just start writing',
      }),
      SlashCommands,
    ],
    content,
    onUpdate: ({ editor }) => {
      onChange(editor.storage.markdown.getMarkdown());
    },
    onSelectionUpdate: ({ editor }) => {
      const isImage = editor.isActive('image');
      const attrs = isImage ? editor.getAttributes('image') : null;
      startTransition(() => {
        setImageMenuVisible(isImage);
        if (attrs) {
          setImgSrc(attrs.src ?? '');
          setImgAlt(attrs.alt ?? '');
        }
      });
    },
    editorProps: {
      attributes: { class: 'md' },
      handleClick(view, pos, event) {
        const target = event.target.closest('a');
        if (!target) return false;
        const href = target.getAttribute('href');
        if (!href || href.includes(':') || !href.endsWith('.md')) return false;
        if (!onNavigateRef.current) return false;
        event.preventDefault();
        onNavigateRef.current(decodeURI(href));
        return true;
      },
      handleDrop(view, event) {
        const droppedFilePath = event.dataTransfer?.getData('application/x-nanowiki-path');
        if (droppedFilePath) {
          event.preventDefault();
          const title = titleFromPath(droppedFilePath);
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (pos) {
            const { schema } = view.state;
            const linkMark = schema.marks.link.create({ href: encodeURI(droppedFilePath) });
            const textNode = schema.text(title, [linkMark]);
            view.dispatch(view.state.tr.insert(pos.pos, textNode));
          }
          return true;
        }
        const files = [...(event.dataTransfer?.files ?? [])];
        const images = files.filter((f) => f.type.startsWith('image/'));
        if (images.length === 0) return false;
        event.preventDefault();
        const dropPos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.to;
        const notePath = filePathRef.current;
        const editor = editorRef.current;
        for (const file of images) {
          // Follow the drop point through edits made while the upload runs
          let pos = dropPos;
          const follow = ({ transaction }) => {
            pos = transaction.mapping.map(pos);
          };
          editor?.on('transaction', follow);
          onImageDropRef
            .current?.(file)
            .then((result) => {
              if (!result?.urlPath) return;
              const image = { src: result.urlPath, alt: file.name.replace(/\.[^.]+$/, '') };
              // Another note is open by now: the image belongs to the one it was dropped on
              if (filePathRef.current !== notePath || !editorRef.current) {
                onImageDetachedRef.current?.(notePath, image);
                return;
              }
              const at = Math.min(pos, editorRef.current.state.doc.content.size);
              editorRef.current.chain().focus().insertContentAt(at, { type: 'image', attrs: image }).run();
            })
            .catch(() => {})
            .finally(() => editor?.off('transaction', follow));
        }
        return true;
      },
    },
  });

  const ai = useAiRewrite(editor, filePath);
  const groups = useMemo(() => slashGroups({ aiAvailable: ai.available }), [ai.available]);

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor || rawMode) return;
    const current = editor.storage.markdown.getMarkdown();
    const loaded = current !== content;
    // Loading a note is not an edit: no autosave, and undo must not reach back into the previous note
    if (loaded) editor.commands.setContent(content, { emitUpdate: false });
    if (loaded || historyPath.current !== filePath) {
      historyPath.current = filePath;
      resetHistory(editor);
    }
  }, [content, filePath]); // eslint-disable-line react-hooks/exhaustive-deps

  // In raw mode the textarea shows rawValue, so it has to follow a newly loaded note
  useEffect(() => {
    if (rawMode && content !== rawValue) setRawValue(content);
  }, [content, filePath]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editor || rawMode) return;
    const timer = setTimeout(() => editor.commands.focus('start'), 80);
    return () => clearTimeout(timer);
  }, [filePath]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleRaw = useCallback(() => {
    if (!rawMode) {
      const md = editor?.storage.markdown.getMarkdown() ?? '';
      setRawValue(md);
      setRawMode(true);
    } else {
      editor?.commands.setContent(rawValue);
      if (editor && historyPath.current !== filePath) {
        historyPath.current = filePath;
        resetHistory(editor);
      }
      onChange(rawValue);
      setRawMode(false);
    }
  }, [rawMode, editor, rawValue, onChange, filePath]);

  const handleRawChange = useCallback(
    (val) => {
      setRawValue(val);
      onChange(val);
    },
    [onChange],
  );

  // Link-to-page picker opens next to the caret.
  const openPicker = useCallback(() => {
    if (!editor) return;
    const coords = editor.view.coordsAtPos(editor.state.selection.from);
    const left = Math.max(12, Math.min(coords.left, window.innerWidth - 332));
    const top = coords.bottom + 300 > window.innerHeight ? Math.max(12, coords.top - 300) : coords.bottom + 8;
    setPicker({ left, top });
  }, [editor]);

  const handleSlashAction = useCallback(
    (action, rect) => {
      if (action === 'ai-page') ai.open('page', rect);
      else if (action === 'link-page') openPicker();
      else if (action === 'image') {
        const url = window.prompt('Image URL:');
        if (url) editor.chain().focus().setImage({ src: url }).run();
      }
    },
    [ai, editor, openPicker],
  );

  const applyImageAttrs = () => {
    editor.commands.updateAttributes('image', { alt: imgAlt, src: imgSrc });
    editor.commands.focus();
  };

  if (!filePath) {
    return (
      <div className="editor" style={{ alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        Select a file to start editing
      </div>
    );
  }

  return (
    <div className="editor" onDragOver={(e) => e.preventDefault()}>
      <header className="pagebar">
        {onShowSidebar && (
          <button className="iconbtn" aria-label="Show sidebar" title="Show sidebar" onClick={onShowSidebar}>
            <Icon name="panelLeft" size={16} />
          </button>
        )}
        <Breadcrumb path={filePath} />
        <div className="pagebar__spacer" />
        <div className="pagebar__actions">
          <span className="savepill-desktop">
            <SavePill dirty={dirty} savedState={savedState} />
          </span>

          {ai.available && !rawMode && (
            <button
              type="button"
              className="aibtn"
              disabled={Boolean(ai.rewriting)}
              onClick={(e) => ai.open('page', e.currentTarget.getBoundingClientRect())}
            >
              <Icon name="sparkles" size={14} />
              {ai.rewriting === 'page' ? 'Rewriting…' : 'AI Rewrite'}
            </button>
          )}

          <div className="seg" role="group" aria-label="Editor mode">
            <button className={!rawMode ? 'active' : ''} aria-pressed={!rawMode} onClick={() => rawMode && toggleRaw()}>
              Editor
            </button>
            <button className={rawMode ? 'active' : ''} aria-pressed={rawMode} onClick={() => !rawMode && toggleRaw()}>
              Raw
            </button>
          </div>

          <div style={{ position: 'relative', display: 'inline-flex' }}>
            <button
              className={`iconbtn${historyOpen ? ' iconbtn--on' : ''}`}
              aria-label="Version history"
              title="Version history"
              onClick={() => setHistoryOpen((v) => !v)}
            >
              <Icon name="history" size={17} />
            </button>
            {historyOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setHistoryOpen(false)} />
                <div className="pop history" style={{ right: 0, top: 'calc(100% + 8px)', zIndex: 60 }}>
                  <HistoryPanel onClose={() => setHistoryOpen(false)} />
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {!rawMode && imageMenuVisible && editor && (
        <div className="imgbar">
          <label htmlFor="nw-img-alt">Alt</label>
          <input
            id="nw-img-alt"
            value={imgAlt}
            onChange={(e) => setImgAlt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyImageAttrs();
              e.stopPropagation();
            }}
            placeholder="alt text"
            style={{ width: 140 }}
          />
          <label htmlFor="nw-img-src">Src</label>
          <input
            id="nw-img-src"
            value={imgSrc}
            onChange={(e) => setImgSrc(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyImageAttrs();
              e.stopPropagation();
            }}
            placeholder="url"
            style={{ width: 220 }}
          />
          <button type="button" className="btn" style={{ height: 26 }} onClick={applyImageAttrs}>
            Apply
          </button>
        </div>
      )}

      <div
        className="canvas"
        ref={canvasRef}
        onClick={(e) => {
          if (rawMode || !editor) return;
          if (!e.target.closest('.ProseMirror, .rail, .aireview, .doc__meta')) editor.commands.focus('end');
        }}
      >
        <div className="canvas__inner">
          {rawMode ? (
            <RawEditor value={rawValue} onChange={handleRawChange} />
          ) : (
            <article className="doc" key={filePath}>
              <div className="doc__meta">
                <span className="doc__icon" aria-hidden="true">
                  <Icon name="page" size={30} stroke={1.2} />
                </span>
                <span className="doc__path">{filePath}</span>
              </div>
              <AiReviewBar ai={ai} />
              <EditorContent editor={editor} />
            </article>
          )}
          {!rawMode && (
            <MetaRail
              filePath={filePath}
              content={content}
              tree={EMPTY_TREE}
              onNavigate={onNavigate}
              canvasRef={canvasRef}
            />
          )}
        </div>
      </div>

      {editor && !rawMode && <BubbleToolbar editor={editor} ai={ai} onLinkToPage={openPicker} />}
      {editor && !rawMode && <SlashMenu editor={editor} groups={groups} onAction={handleSlashAction} />}
      {editor && !rawMode && <TableControls editor={editor} canvasRef={canvasRef} />}
      <AiRewritePopover ai={ai} />
      {picker && editor && <FileLinkPicker editor={editor} style={picker} onClose={() => setPicker(null)} />}
      {ai.error && <Toast message={ai.error} onDismiss={ai.clearError} />}
    </div>
  );
}
