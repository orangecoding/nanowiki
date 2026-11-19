/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState } from 'react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useEditorState } from '@tiptap/react';
import { Icon } from '../Icon.jsx';
import { MenuItem } from './SlashMenu.jsx';
import { BLOCK_TYPES, currentBlockTitle } from './blocks.js';

const keepSelection = (e) => e.preventDefault();

function shouldShow({ editor, state }) {
  const { selection } = state;
  if (selection.empty || selection.node) return false;
  if (!editor.isEditable || !editor.isFocused) return false;
  if (editor.isActive('codeBlock') || editor.isActive('image')) return false;
  return state.doc.textBetween(selection.from, selection.to).trim().length > 0;
}

function Btn({ label, active, onClick, children }) {
  return (
    <button
      type="button"
      className={`bubble__btn${active ? ' active' : ''}`}
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={keepSelection}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Formatting toolbar that floats above selected text. */
export function BubbleToolbar({ editor, ai, onLinkToPage }) {
  const [turnOpen, setTurnOpen] = useState(false);
  const marks = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      block: currentBlockTitle(e),
    }),
  });

  const setLink = () => {
    if (marks.link) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const url = window.prompt('Enter URL:');
    if (url) editor.chain().focus().setLink({ href: url }).run();
  };

  const turnInto = (block) => {
    setTurnOpen(false);
    block.apply(editor.chain().focus().clearNodes()).run();
  };

  return (
    <BubbleMenu
      editor={editor}
      shouldShow={shouldShow}
      options={{ placement: 'top-start', offset: 8, onHide: () => setTurnOpen(false) }}
      className="bubble"
      role="toolbar"
      aria-label="Format selection"
    >
      {ai.available && (
        <>
          <button
            type="button"
            className="bubble__btn bubble__btn--ai"
            onMouseDown={keepSelection}
            disabled={Boolean(ai.rewriting)}
            onClick={(e) => ai.open('selection', e.currentTarget.getBoundingClientRect())}
          >
            <Icon name="sparkles" size={14} />
            {ai.rewriting === 'selection' ? 'Rewriting…' : 'AI Rewrite'}
          </button>
          <span className="bubble__sep" aria-hidden="true" />
        </>
      )}

      <div className="bubble__turn">
        <button
          type="button"
          className={`bubble__btn${turnOpen ? ' active' : ''}`}
          aria-haspopup="menu"
          aria-expanded={turnOpen}
          onMouseDown={keepSelection}
          onClick={() => setTurnOpen((v) => !v)}
        >
          {marks.block}
          <Icon name="chevronDown" size={12} />
        </button>
        {turnOpen && (
          <div className="turnmenu floating" role="menu" aria-label="Turn into">
            <div className="menu-label">Turn into</div>
            {BLOCK_TYPES.map((block) => (
              <MenuItem
                key={block.id}
                item={block}
                selected={block.title === marks.block}
                onHover={() => {}}
                onSelect={() => turnInto(block)}
              />
            ))}
          </div>
        )}
      </div>
      <span className="bubble__sep" aria-hidden="true" />

      <Btn label="Bold" active={marks.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Icon name="bold" size={15} stroke={2} />
      </Btn>
      <Btn label="Italic" active={marks.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Icon name="italic" size={15} />
      </Btn>
      <Btn label="Strikethrough" active={marks.strike} onClick={() => editor.chain().focus().toggleStrike().run()}>
        <Icon name="strike" size={15} />
      </Btn>
      <Btn label="Inline code" active={marks.code} onClick={() => editor.chain().focus().toggleCode().run()}>
        <Icon name="code" size={15} />
      </Btn>
      <span className="bubble__sep" aria-hidden="true" />
      <Btn label={marks.link ? 'Remove link' : 'Insert link'} active={marks.link} onClick={setLink}>
        <Icon name="link" size={15} />
      </Btn>
      <Btn label="Link to page" active={false} onClick={onLinkToPage}>
        <Icon name="linkPage" size={15} />
      </Btn>
    </BubbleMenu>
  );
}
