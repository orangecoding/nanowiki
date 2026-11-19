/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// Mermaid is large, so it is only loaded once a page actually contains a diagram.
let mermaidPromise = null;
let renderCount = 0;

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then(({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: "Inter, ui-sans-serif, -apple-system, 'Segoe UI', sans-serif",
        themeVariables: {
          fontSize: '14px',
          background: '#ffffff',
          primaryColor: '#ffffff',
          primaryBorderColor: '#dcd9d2',
          primaryTextColor: '#33322e',
          secondaryColor: '#f4f2ee',
          tertiaryColor: '#fbfaf8',
          lineColor: '#8f8c84',
          textColor: '#33322e',
          noteBkgColor: '#f4f2ee',
          noteBorderColor: '#dcd9d2',
          actorBkg: '#ffffff',
          actorBorder: '#dcd9d2',
          actorTextColor: '#1f1e1b',
          signalColor: '#6b6963',
          signalTextColor: '#45443f',
        },
      });
      return mermaid;
    });
  }
  return mermaidPromise;
}

/**
 * Render Mermaid source to an SVG string. Throws with Mermaid's parse error
 * for invalid source; parsing first keeps Mermaid from leaving error nodes in the DOM.
 */
export async function renderMermaid(code) {
  const mermaid = await loadMermaid();
  await mermaid.parse(code);
  renderCount += 1;
  const { svg } = await mermaid.render(`nw-mermaid-${renderCount}`, code);
  return svg;
}

const KINDS = [
  { test: /^(flowchart|graph)\b/, label: 'Flowchart', icon: 'flow' },
  { test: /^sequenceDiagram\b/, label: 'Sequence diagram', icon: 'sequence' },
  { test: /^mindmap\b/, label: 'Mind map', icon: 'mindmap' },
  { test: /^gantt\b/, label: 'Gantt chart', icon: 'gantt' },
];

/** Diagram type for the block header, read from the first non-empty line. */
export function diagramKind(code) {
  const first = (code || '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('%%'));
  const kind = first && KINDS.find((k) => k.test.test(first));
  return kind || { label: 'Diagram', icon: 'flow' };
}

export const DIAGRAM_TEMPLATES = {
  flowchart: ['flowchart LR', '  A[Start] --> B{Decision}', '  B -->|yes| C[Do it]', '  B -->|no| D[Skip it]'].join(
    '\n',
  ),
  sequence: [
    'sequenceDiagram',
    '  participant C as Client',
    '  participant S as Server',
    '  C->>S: request',
    '  S-->>C: response',
  ].join('\n'),
  mindmap: ['mindmap', '  root((Topic))', '    First idea', '    Second idea', '      Detail'].join('\n'),
  gantt: [
    'gantt',
    '  dateFormat YYYY-MM-DD',
    '  section Phase 1',
    '  First task :a1, 2026-01-05, 7d',
    '  Second task :after a1, 5d',
  ].join('\n'),
};
