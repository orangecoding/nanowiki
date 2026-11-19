/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useEffect, useCallback } from 'react';
import { getLlmConfig, rewriteWithLlm } from '../../api.js';

export const TONES = ['Neutral', 'Formal', 'Casual', 'Friendly'];
export const STYLES = ['Professional', 'Creative', 'Concise', 'Detailed'];

const POPOVER_W = 400;

/**
 * AI rewrite state for one editor. `mode` is 'page' (whole document) or
 * 'selection'. After a rewrite, `review` holds the markdown from before the
 * first rewrite so the user can revert or accept.
 */
export function useAiRewrite(editor, filePath) {
  const [provider, setProvider] = useState(null);
  const [tone, setTone] = useState('Neutral');
  const [style, setStyle] = useState('Professional');
  const [popover, setPopover] = useState(null);
  const [rewriting, setRewriting] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getLlmConfig()
      .then(({ provider }) => setProvider(provider))
      .catch(() => {});
  }, []);

  // A pending review belongs to the page it was made on.
  useEffect(() => {
    setReview(null);
    setPopover(null);
  }, [filePath]);

  const open = useCallback((mode, rect) => {
    const r = rect || { left: 120, bottom: 120, top: 120 };
    const left = Math.max(12, Math.min(r.left, window.innerWidth - POPOVER_W - 12));
    const below = r.bottom + 8;
    const top = below + 320 > window.innerHeight ? Math.max(12, r.top - 8 - 320) : below;
    setPopover({ mode, top, left });
  }, []);

  const close = useCallback(() => setPopover(null), []);

  const run = useCallback(async () => {
    if (!editor || !popover) return;
    const { mode } = popover;
    setPopover(null);

    const before = editor.storage.markdown.getMarkdown();
    let input = before;
    let range = null;
    if (mode === 'selection') {
      const { from, to } = editor.state.selection;
      if (from === to) return;
      range = { from, to };
      input = editor.state.doc.textBetween(from, to, '\n\n');
    }

    setRewriting(mode);
    try {
      const { result } = await rewriteWithLlm(input, tone, style);
      if (range) editor.chain().focus().insertContentAt(range, result).run();
      else editor.commands.setContent(result);
      setReview((prev) => prev ?? { prev: before, mode, tone, style });
    } catch (err) {
      setError(err.message || 'Rewrite failed. Please try again.');
    } finally {
      setRewriting(null);
    }
  }, [editor, popover, tone, style]);

  const accept = useCallback(() => setReview(null), []);

  const revert = useCallback(() => {
    if (review && editor) editor.commands.setContent(review.prev);
    setReview(null);
  }, [editor, review]);

  return {
    available: Boolean(provider),
    tone,
    setTone,
    style,
    setStyle,
    popover,
    open,
    close,
    run,
    rewriting,
    review,
    accept,
    revert,
    error,
    clearError: () => setError(null),
  };
}
