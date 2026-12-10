/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import '@testing-library/jest-dom';

// jsdom has no layout; ProseMirror asks for rects when it scrolls the selection into view
const emptyRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
for (const proto of [Range.prototype, Element.prototype]) {
  proto.getClientRects ??= () => Object.assign([emptyRect], { item: () => emptyRect });
  proto.getBoundingClientRect ??= () => emptyRect;
}
document.elementFromPoint ??= () => null;
