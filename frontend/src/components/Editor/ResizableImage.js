/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { ResizableImageView } from './ResizableImageView.jsx';

// A markdown link destination ends at whitespace or an unbalanced parenthesis
function linkSafe(src) {
  return src.replace(/[\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
}

export const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => {
          const w = el.getAttribute('width') || el.style.width;
          if (!w) return null;
          return /^\d+$/.test(w) ? `${w}px` : w;
        },
        renderHTML: (attrs) => (attrs.width ? { width: parseInt(attrs.width), style: `width: ${attrs.width}` } : {}),
      },
    };
  },

  // tiptap-markdown picks up storage.markdown for custom serialization
  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          const { src, alt, title, width } = node.attrs;
          if (width) {
            const w = parseInt(width);
            const escapedSrc = (src || '').replace(/"/g, '&quot;');
            const escapedAlt = (alt || '').replace(/"/g, '&quot;');
            state.write(`<img src="${escapedSrc}" alt="${escapedAlt}" width="${w}" />`);
          } else {
            state.write(
              `![${state.esc(alt || '')}](${state.esc(linkSafe(src || ''))}${title ? ` ${state.quote(title)}` : ''})`,
            );
          }
          // The image is a block of its own: without this the next block is glued onto its line
          state.closeBlock(node);
        },
        parse: {
          // handled by markdown-it
        },
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(ResizableImageView);
  },
});
