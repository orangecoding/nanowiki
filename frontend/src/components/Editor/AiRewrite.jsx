/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { Icon } from '../Icon.jsx';
import { TONES, STYLES } from './useAiRewrite.js';

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="ai-pop__group">
      <span className="ai-pop__label">{label}</span>
      <div className="ai-pop__seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o}
            type="button"
            className={`ai-pop__seg-btn${value === o ? ' active' : ''}`}
            aria-pressed={value === o}
            onClick={() => onChange(o)}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AiRewritePopover({ ai }) {
  if (!ai.popover) return null;
  const { mode, top, left } = ai.popover;
  return (
    <>
      <div className="ai-scrim" onMouseDown={ai.close} />
      <div className="ai-pop floating" role="dialog" aria-label="AI Rewrite" style={{ top, left }}>
        <div className="ai-pop__title">
          <Icon name="sparkles" size={15} />
          {mode === 'selection' ? 'Rewrite selection with AI' : 'Rewrite page with AI'}
        </div>
        <Segmented label="Tone" options={TONES} value={ai.tone} onChange={ai.setTone} />
        <Segmented label="Style" options={STYLES} value={ai.style} onChange={ai.setStyle} />
        <div className="ai-pop__actions">
          <button type="button" className="btn" onClick={ai.close}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" onClick={ai.run}>
            Rewrite
          </button>
        </div>
      </div>
    </>
  );
}

export function AiReviewBar({ ai }) {
  if (!ai.review) return null;
  const { mode, tone, style } = ai.review;
  return (
    <div className="aireview floating" role="status">
      <Icon name="sparkles" size={16} />
      <span className="aireview__title">
        {mode === 'selection' ? 'Selection rewritten with AI' : 'Page rewritten with AI'}
      </span>
      <span className="aireview__meta">
        {tone} · {style}
      </span>
      <span className="aireview__spacer" />
      <div className="aireview__actions">
        <button type="button" className="btn" onClick={ai.revert}>
          <Icon name="undo" size={14} />
          Revert
        </button>
        <button type="button" className="btn btn--primary" onClick={ai.accept}>
          <Icon name="check" size={14} />
          Accept
        </button>
      </div>
    </div>
  );
}
