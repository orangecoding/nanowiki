/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useEffect } from 'react';
import { NodeViewWrapper, NodeViewContent } from '@tiptap/react';
import { Selection } from '@tiptap/pm/state';
import { Icon } from '../Icon.jsx';
import { renderMermaid, diagramKind } from './mermaid.js';

const VIEWS = [
  ['code', 'Code'],
  ['split', 'Split'],
  ['preview', 'Preview'],
];

function selectionInside(editor, getPos, node) {
  const pos = getPos();
  if (typeof pos !== 'number') return false;
  const { from } = editor.state.selection;
  return from > pos && from < pos + node.nodeSize;
}

function MermaidBlock({ node, editor, getPos }) {
  const code = node.textContent;
  const [view, setView] = useState(() => (selectionInside(editor, getPos, node) ? 'split' : 'preview'));
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const editing = view !== 'preview';
  const kind = diagramKind(code);

  // Render the diagram shortly after typing stops.
  useEffect(() => {
    if (!code.trim()) {
      setSvg('');
      setError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      renderMermaid(code)
        .then((out) => {
          if (cancelled) return;
          setSvg(out);
          setError(null);
        })
        .catch((err) => {
          if (!cancelled) setError(String(err?.message || err).trim());
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code]);

  // The source is hidden in preview, so open the editor when the caret moves into it.
  useEffect(() => {
    const onSelection = () => {
      if (selectionInside(editor, getPos, node)) setView((v) => (v === 'preview' ? 'split' : v));
    };
    editor.on('selectionUpdate', onSelection);
    return () => editor.off('selectionUpdate', onSelection);
  }, [editor, getPos, node]);

  const done = () => {
    setView('preview');
    const pos = getPos();
    if (typeof pos !== 'number') return;
    const after = pos + node.nodeSize;
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.setSelection(Selection.near(tr.doc.resolve(Math.min(after, tr.doc.content.size)), 1));
        return true;
      })
      .run();
  };

  const edit = () => {
    setView('split');
    const pos = getPos();
    if (typeof pos === 'number')
      editor
        .chain()
        .focus()
        .setTextSelection(pos + node.nodeSize - 1)
        .run();
  };

  const copySvg = async () => {
    if (!svg) return;
    try {
      await navigator.clipboard.writeText(svg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard not available */
    }
  };

  return (
    <NodeViewWrapper className={`diagram diagram--${view}${editing ? ' diagram--editing' : ''}`}>
      <div className="diagram__head" contentEditable={false}>
        <span className="diagram__kind">
          <Icon name={kind.icon} size={14} />
          Mermaid · {kind.label}
        </span>
        <div className="diagram__actions">
          {editing && (
            <div className="seg" role="group" aria-label="Diagram view">
              {VIEWS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={view === id ? 'active' : ''}
                  aria-pressed={view === id}
                  onClick={() => setView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="diagram__btn"
            onClick={copySvg}
            disabled={!svg}
            aria-label="Copy diagram as SVG"
            title="Copy diagram as SVG"
          >
            <Icon name={copied ? 'check' : 'copy'} size={14} />
            {editing && (copied ? 'Copied' : 'Copy SVG')}
          </button>
          {editing ? (
            <button type="button" className="diagram__done" onClick={done}>
              Done
            </button>
          ) : (
            <button type="button" className="diagram__btn" onClick={edit}>
              <Icon name="edit" size={14} />
              Edit
            </button>
          )}
        </div>
      </div>

      <div className="diagram__body">
        <div className="diagram__code">
          <pre spellCheck={false}>
            <NodeViewContent as="code" className="language-mermaid" />
          </pre>
        </div>
        <div className="diagram__preview" contentEditable={false} onDoubleClick={edit}>
          {error ? (
            <div className="diagram__error" role="alert">
              {error}
            </div>
          ) : svg ? (
            <div className="diagram__svg" dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <span className="diagram__empty">{code.trim() ? 'Rendering…' : 'Write Mermaid code to see a preview'}</span>
          )}
        </div>
      </div>

      {editing && (
        <div className="diagram__foot" contentEditable={false}>
          <span>Preview updates as you type</span>
          <span>
            Stored in the page as a <span className="mono">```mermaid</span> block
          </span>
        </div>
      )}
    </NodeViewWrapper>
  );
}

/** Node view for code blocks: Mermaid source renders as a diagram, everything else as highlighted code. */
export function CodeBlockView(props) {
  const language = props.node.attrs.language;
  if (language === 'mermaid') return <MermaidBlock {...props} />;
  return (
    <NodeViewWrapper className="codeblock">
      {language && (
        <span className="codeblock__lang" contentEditable={false}>
          {language}
        </span>
      )}
      <pre spellCheck={false}>
        <NodeViewContent as="code" className={language ? `language-${language}` : undefined} />
      </pre>
    </NodeViewWrapper>
  );
}
