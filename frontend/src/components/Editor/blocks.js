/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DIAGRAM_TEMPLATES } from './mermaid.js';

/**
 * Block types shared by the "Turn into" menu and the slash menu.
 * `apply` receives a command chain and returns it.
 */
export const BLOCK_TYPES = [
  {
    id: 'text',
    title: 'Text',
    icon: 'text',
    keywords: 'paragraph plain',
    isActive: (e) => e.isActive('paragraph'),
    apply: (c) => c.setParagraph(),
  },
  {
    id: 'h1',
    title: 'Heading 1',
    iconText: 'H1',
    hint: '#',
    keywords: 'title heading big',
    isActive: (e) => e.isActive('heading', { level: 1 }),
    apply: (c) => c.setHeading({ level: 1 }),
  },
  {
    id: 'h2',
    title: 'Heading 2',
    iconText: 'H2',
    hint: '##',
    keywords: 'heading subtitle',
    isActive: (e) => e.isActive('heading', { level: 2 }),
    apply: (c) => c.setHeading({ level: 2 }),
  },
  {
    id: 'h3',
    title: 'Heading 3',
    iconText: 'H3',
    hint: '###',
    keywords: 'heading small',
    isActive: (e) => e.isActive('heading', { level: 3 }),
    apply: (c) => c.setHeading({ level: 3 }),
  },
  {
    id: 'bullet',
    title: 'Bulleted list',
    icon: 'list',
    hint: '-',
    keywords: 'unordered ul list',
    isActive: (e) => e.isActive('bulletList'),
    apply: (c) => c.toggleBulletList(),
  },
  {
    id: 'ordered',
    title: 'Numbered list',
    icon: 'listOrdered',
    hint: '1.',
    keywords: 'ordered ol list',
    isActive: (e) => e.isActive('orderedList'),
    apply: (c) => c.toggleOrderedList(),
  },
  {
    id: 'quote',
    title: 'Quote',
    icon: 'quote',
    hint: '>',
    keywords: 'blockquote citation',
    isActive: (e) => e.isActive('blockquote'),
    apply: (c) => c.toggleBlockquote(),
  },
  {
    id: 'code',
    title: 'Code block',
    icon: 'codeBlock',
    hint: '```',
    keywords: 'snippet pre code',
    isActive: (e) => e.isActive('codeBlock'),
    apply: (c) => c.setCodeBlock(),
  },
];

/** Label of the block the selection sits in, for the "Turn into" button. */
export function currentBlockTitle(editor) {
  const nonText = BLOCK_TYPES.slice(1).find((b) => b.isActive(editor));
  return (nonText || BLOCK_TYPES[0]).title;
}

const diagram = (id, title, icon, keywords) => ({
  id,
  title,
  icon,
  keywords: `diagram mermaid ${keywords}`,
  apply: (c) =>
    c.insertContent({
      type: 'codeBlock',
      attrs: { language: 'mermaid' },
      content: [{ type: 'text', text: DIAGRAM_TEMPLATES[id] }],
    }),
});

/** Groups shown in the slash menu. Items either `apply` a chain or name an `action` the editor handles. */
export function slashGroups({ aiAvailable }) {
  return [
    aiAvailable && {
      label: 'AI',
      items: [
        {
          id: 'ai-page',
          title: 'Rewrite page',
          icon: 'sparkles',
          accent: true,
          hintText: 'Tone and style',
          keywords: 'ai llm rewrite improve',
          action: 'ai-page',
        },
      ],
    },
    { label: 'Basic blocks', items: BLOCK_TYPES },
    {
      label: 'Insert',
      items: [
        {
          id: 'table',
          title: 'Table',
          icon: 'table',
          keywords: 'grid rows columns',
          apply: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
        },
        { id: 'image', title: 'Image', icon: 'image', keywords: 'picture photo url', action: 'image' },
        { id: 'link-page', title: 'Link to page', icon: 'linkPage', keywords: 'file wiki link', action: 'link-page' },
      ],
    },
    {
      label: 'Diagrams',
      tag: 'Mermaid',
      items: [
        diagram('flowchart', 'Flowchart', 'flow', 'flow graph chart'),
        diagram('sequence', 'Sequence diagram', 'sequence', 'sequence messages'),
        diagram('mindmap', 'Mind map', 'mindmap', 'mind map ideas'),
        diagram('gantt', 'Gantt chart', 'gantt', 'gantt timeline plan schedule'),
      ],
    },
  ].filter(Boolean);
}

/** Groups and items matching the text typed after the slash. */
export function filterSlashGroups(groups, query) {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => i.title.toLowerCase().includes(q) || i.keywords.includes(q)),
    }))
    .filter((g) => g.items.length > 0);
}

/**
 * The open slash command at the caret: a "/" at the start of a text block or
 * after whitespace, followed by the query typed so far.
 */
export function findSlashQuery(state) {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, null, '￼');
  const match = /(?:^|\s)\/([\p{L}\p{N}-]*)$/u.exec(before);
  if (!match) return null;
  const query = match[1];
  return { query, from: $from.pos - query.length - 1, to: $from.pos };
}

/** Installs (or clears, with null) the key handler the SlashCommands plugin consults first. */
export function setSlashKeyHandler(editor, handler) {
  if (editor.storage.slashCommands) editor.storage.slashCommands.onKeyDown = handler;
}

/** Lets the slash menu take arrow keys, Enter and Escape before the editor does. */
export const SlashCommands = Extension.create({
  name: 'slashCommands',
  addStorage() {
    return { onKeyDown: null };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('slashCommands'),
        props: {
          handleKeyDown: (_view, event) => Boolean(editor.storage.slashCommands?.onKeyDown?.(event)),
        },
      }),
    ];
  },
});
