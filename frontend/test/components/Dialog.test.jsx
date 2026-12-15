/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { Dialog } from '../../src/components/Dialog.jsx';

it('starts a prompt with the default value', () => {
  render(<Dialog type="prompt" message="Name" defaultValue="Mac" onSubmit={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByRole('textbox')).toHaveValue('Mac');
});

it('labels the confirm button as asked, Delete by default', () => {
  const { unmount } = render(
    <Dialog type="confirm" message="Rotate?" confirmLabel="Rotate" onConfirm={vi.fn()} onCancel={vi.fn()} />,
  );
  expect(screen.getByRole('button', { name: 'Rotate' })).toBeInTheDocument();
  unmount();
  render(<Dialog type="confirm" message="Delete?" onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
});
