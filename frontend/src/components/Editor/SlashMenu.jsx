/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import { Icon } from '../Icon.jsx';
import { findSlashQuery, filterSlashGroups, setSlashKeyHandler } from './blocks.js';

const MENU_W = 320;
const MENU_MAX_H = 430;

export function MenuItem({ item, selected, onSelect, onHover }) {
  return (
    <button
      type="button"
      className={`menu-item${selected ? ' sel' : ''}`}
      aria-selected={selected}
      role="option"
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={onHover}
      onClick={onSelect}
    >
      <span className={`menu-item__icon${item.accent ? ' menu-item__icon--accent' : ''}`}>
        {item.iconText ? item.iconText : <Icon name={item.icon} size={14} />}
      </span>
      <span className="menu-item__title">{item.title}</span>
      {item.hint && <span className="menu-item__hint">{item.hint}</span>}
      {item.hintText && <span className="menu-item__hint menu-item__hint--text">{item.hintText}</span>}
    </button>
  );
}

/**
 * Block menu that opens when "/" is typed. `onAction(action, rect)` handles
 * items that need UI outside the editor (AI, image URL, page links).
 */
export function SlashMenu({ editor, groups, onAction }) {
  const [slash, setSlash] = useState(null);
  const [index, setIndex] = useState(0);
  const dismissedAt = useRef(null);
  const listRef = useRef(null);
  const menuRef = useRef(null);

  const filtered = useMemo(() => {
    if (!slash) return [];
    let start = 0;
    return filterSlashGroups(groups, slash.query).map((g) => {
      const section = { ...g, start };
      start += g.items.length;
      return section;
    });
  }, [groups, slash]);
  const flat = useMemo(() => filtered.flatMap((g) => g.items), [filtered]);

  // Track the slash query as the document and selection change.
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const found = editor.isEditable ? findSlashQuery(editor.state) : null;
      if (!found) {
        dismissedAt.current = null;
        setSlash(null);
        return;
      }
      if (dismissedAt.current === found.from) {
        setSlash(null);
        return;
      }
      const coords = editor.view.coordsAtPos(found.from);
      setSlash({ ...found, left: coords.left, top: coords.top, bottom: coords.bottom });
    };
    const close = () => setSlash(null);
    editor.on('transaction', update);
    editor.on('blur', close);
    return () => {
      editor.off('transaction', update);
      editor.off('blur', close);
    };
  }, [editor]);

  const query = slash?.query;
  useEffect(() => setIndex(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector('.menu-item.sel')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const select = (item) => {
    if (!item || !slash) return;
    const rect = menuRef.current?.getBoundingClientRect();
    const chain = editor.chain().focus().deleteRange({ from: slash.from, to: slash.to });
    setSlash(null);
    if (item.apply) {
      item.apply(chain).run();
    } else {
      chain.run();
      onAction(item.action, rect);
    }
  };

  // Keyboard handling runs inside the editor through the SlashCommands extension.
  const latest = useRef(null);
  useEffect(() => {
    latest.current = { slash, flat, index, select };
  });
  useEffect(() => {
    if (!editor) return;
    setSlashKeyHandler(editor, (event) => {
      if (!latest.current) return false;
      const { slash: open, flat: items, index: i, select: pick } = latest.current;
      if (!open) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (!items.length) return true;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setIndex((i + step + items.length) % items.length);
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        if (!items.length) return false;
        pick(items[i]);
        return true;
      }
      if (event.key === 'Escape') {
        dismissedAt.current = open.from;
        setSlash(null);
        return true;
      }
      return false;
    });
    return () => setSlashKeyHandler(editor, null);
  }, [editor]);

  if (!slash) return null;

  const left = Math.max(12, Math.min(slash.left, window.innerWidth - MENU_W - 12));
  const fitsBelow = slash.bottom + 6 + MENU_MAX_H < window.innerHeight;
  const pos = fitsBelow ? { left, top: slash.bottom + 6 } : { left, bottom: window.innerHeight - slash.top + 6 };

  return (
    <div className="slash floating" style={pos} ref={menuRef}>
      <div className="slash__list" role="listbox" aria-label="Insert block" ref={listRef}>
        {flat.length === 0 && <div className="slash__empty">No matching blocks</div>}
        {filtered.map(({ start, ...group }) => {
          return (
            <Fragment key={group.label}>
              <div className="menu-label">
                <span>{group.label}</span>
                {group.tag && <span className="menu-label__tag">{group.tag}</span>}
              </div>
              {group.items.map((item, i) => (
                <MenuItem
                  key={item.id}
                  item={item}
                  selected={start + i === index}
                  onHover={() => setIndex(start + i)}
                  onSelect={() => select(item)}
                />
              ))}
            </Fragment>
          );
        })}
      </div>
      <div className="slash__foot">
        <span>↑↓ to move</span>
        <span>↵ to insert</span>
        <span>esc to close</span>
      </div>
    </div>
  );
}
