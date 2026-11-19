/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { TextSelection } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { Icon } from '../Icon.jsx';

const keepFocus = (e) => e.preventDefault();

/** Position of the table node that contains `pos`, or null. */
function tableAt(doc, pos) {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type.name === 'table') return { pos: $pos.before(d), depth: d, $pos };
  }
  return null;
}

function tableDom(view, tablePos) {
  const dom = view.nodeDOM(tablePos);
  if (!dom) return null;
  return dom.nodeName === 'TABLE' ? dom : dom.querySelector?.('table');
}

/** Puts the caret into a table cell. */
function focusCell(editor, tablePos, row, col) {
  const table = editor.state.doc.nodeAt(tablePos);
  if (!table) return;
  const map = TableMap.get(table);
  const cellPos = tablePos + 1 + map.positionAt(Math.min(row, map.height - 1), Math.min(col, map.width - 1), table);
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.setSelection(TextSelection.near(tr.doc.resolve(cellPos + 1)));
      return true;
    })
    .run();
}

function ToolBtn({ label, icon, onClick, disabled, danger }) {
  return (
    <button
      type="button"
      className={`bubble__btn${danger ? ' bubble__btn--danger' : ''}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      <Icon name={icon} size={15} />
    </button>
  );
}

/**
 * Controls for the table under the caret or the mouse: a toolbar for row and
 * column edits, plus "+" bars on the right and bottom edge. The first row stays
 * the header row, because Markdown tables need exactly one.
 */
export function TableControls({ editor, canvasRef }) {
  const [info, setInfo] = useState(null);
  const hovered = useRef(null);
  const hideTimer = useRef(null);

  const measure = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const { state, view } = editor;
    let found = null;
    let row = null;
    let col = null;

    if (editor.isFocused) {
      const t = tableAt(state.doc, state.selection.from);
      if (t) {
        found = t.pos;
        row = t.$pos.index(t.depth);
        col = t.$pos.index(t.depth + 1);
      }
    }
    if (found == null && hovered.current) {
      try {
        const cell = hovered.current.querySelector('th, td');
        const t = cell && tableAt(state.doc, view.posAtDOM(cell, 0));
        if (t) found = t.pos;
      } catch {
        /* table left the document */
      }
    }

    const table = found != null ? state.doc.nodeAt(found) : null;
    const dom = table ? tableDom(view, found) : null;
    if (!table || !dom) {
      setInfo(null);
      return;
    }
    const map = TableMap.get(table);
    const rect = dom.getBoundingClientRect();
    const bounds = canvasRef?.current?.getBoundingClientRect();
    const wrapper = dom.parentElement?.classList.contains('tableWrapper') ? dom.parentElement : dom;
    const visible = wrapper.getBoundingClientRect();
    if (bounds && (rect.bottom < bounds.top || rect.top > bounds.bottom)) {
      setInfo(null);
      return;
    }
    setInfo({
      pos: found,
      rows: map.height,
      cols: map.width,
      row,
      col,
      top: rect.top,
      left: visible.left,
      right: Math.min(rect.right, visible.right),
      bottom: rect.bottom,
      minTop: bounds ? bounds.top + 6 : 6,
    });
  }, [editor, canvasRef]);

  useEffect(() => {
    if (!editor) return;
    const view = editor.view;
    const onOver = (e) => {
      const table = e.target.closest?.('table');
      if (!table) return;
      clearTimeout(hideTimer.current);
      if (hovered.current !== table) {
        hovered.current = table;
        measure();
      }
    };
    const onLeave = () => {
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => {
        hovered.current = null;
        measure();
      }, 250);
    };
    const onBlur = () => setTimeout(measure, 0);
    editor.on('transaction', measure);
    editor.on('focus', measure);
    editor.on('blur', onBlur);
    view.dom.addEventListener('mouseover', onOver);
    view.dom.addEventListener('mouseleave', onLeave);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(hideTimer.current);
      editor.off('transaction', measure);
      editor.off('focus', measure);
      editor.off('blur', onBlur);
      view.dom.removeEventListener('mouseover', onOver);
      view.dom.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [editor, measure]);

  if (!info) return null;

  // Keep the controls alive while the mouse moves from the table onto them.
  const hold = () => clearTimeout(hideTimer.current);
  const release = () => {
    if (!hovered.current) return;
    hideTimer.current = setTimeout(() => {
      hovered.current = null;
      measure();
    }, 250);
  };

  const inTable = info.row != null;
  const inHeader = info.row === 0;
  const run = (command) => command(editor.chain().focus()).run();
  // Edge buttons add after the last column or row and move the caret into the new cells.
  const addColumnAtEnd = () => {
    const row = info.row ?? 0;
    focusCell(editor, info.pos, row, info.cols - 1);
    editor.chain().focus().addColumnAfter().run();
    focusCell(editor, info.pos, row, info.cols);
  };
  const addRowAtEnd = () => {
    focusCell(editor, info.pos, info.rows - 1, 0);
    editor.chain().focus().addRowAfter().run();
    focusCell(editor, info.pos, info.rows, 0);
  };

  return (
    <>
      {inTable && (
        <div
          className="bubble tablebar"
          role="toolbar"
          aria-label="Table"
          style={{ left: info.left, top: Math.max(info.minTop, info.top - 46) }}
          onMouseEnter={hold}
          onMouseLeave={release}
        >
          <ToolBtn
            label="Insert row above"
            icon="rowAbove"
            disabled={inHeader}
            onClick={() => run((c) => c.addRowBefore())}
          />
          <ToolBtn label="Insert row below" icon="rowBelow" onClick={() => run((c) => c.addRowAfter())} />
          <span className="bubble__sep" aria-hidden="true" />
          <ToolBtn label="Insert column left" icon="colLeft" onClick={() => run((c) => c.addColumnBefore())} />
          <ToolBtn label="Insert column right" icon="colRight" onClick={() => run((c) => c.addColumnAfter())} />
          <span className="bubble__sep" aria-hidden="true" />
          <ToolBtn
            label={inHeader ? 'The header row cannot be deleted' : 'Delete row'}
            icon="rowDelete"
            disabled={inHeader || info.rows < 2}
            onClick={() => run((c) => c.deleteRow())}
          />
          <ToolBtn
            label="Delete column"
            icon="colDelete"
            disabled={info.cols < 2}
            onClick={() => run((c) => c.deleteColumn())}
          />
          <span className="bubble__sep" aria-hidden="true" />
          <ToolBtn label="Delete table" icon="trash" danger onClick={() => run((c) => c.deleteTable())} />
        </div>
      )}
      <button
        type="button"
        className="tableadd tableadd--col"
        aria-label="Add column"
        title="Add column"
        style={{ left: info.right + 4, top: info.top, height: info.bottom - info.top }}
        onMouseDown={keepFocus}
        onMouseEnter={hold}
        onMouseLeave={release}
        onClick={addColumnAtEnd}
      >
        <Icon name="plus" size={13} />
      </button>
      <button
        type="button"
        className="tableadd tableadd--row"
        aria-label="Add row"
        title="Add row"
        style={{ left: info.left, top: info.bottom + 4, width: info.right - info.left }}
        onMouseDown={keepFocus}
        onMouseEnter={hold}
        onMouseLeave={release}
        onClick={addRowAtEnd}
      >
        <Icon name="plus" size={13} />
      </button>
    </>
  );
}
