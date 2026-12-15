/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { render, screen, act, fireEvent } from '@testing-library/react';
import { vi, it, expect, beforeEach } from 'vitest';

let unauthorized;
vi.mock('../../src/api.js', () => ({
  getAuthStatus: vi.fn(),
  setUnauthorizedHandler: vi.fn((fn) => {
    unauthorized = fn;
  }),
}));
vi.mock('../../src/utils/passkeys.js', () => ({
  passkeysSupported: () => true,
  signInWithPasskey: vi.fn().mockResolvedValue(undefined),
  describeSignInError: (error) => error.message,
}));

const api = await import('../../src/api.js');
const { signInWithPasskey } = await import('../../src/utils/passkeys.js');
const { AuthGate } = await import('../../src/components/AuthGate.jsx');

const renderGate = () =>
  render(
    <AuthGate>
      <div>wiki app</div>
    </AuthGate>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

it('renders the login screen and not the app when Login is on without a session', async () => {
  api.getAuthStatus.mockResolvedValue({ loginEnabled: true, authenticated: false });
  renderGate();
  expect(await screen.findByRole('button', { name: /sign in with passkey/i })).toBeInTheDocument();
  expect(screen.queryByText('wiki app')).toBeNull();
});

it('renders the app when Login is off', async () => {
  api.getAuthStatus.mockResolvedValue({ loginEnabled: false, authenticated: false });
  renderGate();
  expect(await screen.findByText('wiki app')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /sign in with passkey/i })).toBeNull();
});

it('shows the overlay over the app after a 401 and takes the focus from the editor', async () => {
  api.getAuthStatus.mockResolvedValue({ loginEnabled: true, authenticated: true });
  renderGate();
  await screen.findByText('wiki app');
  act(() => unauthorized());
  expect(screen.getByRole('button', { name: /sign in with passkey/i })).toHaveFocus();
  expect(screen.getByText('wiki app')).toBeInTheDocument();
});

it('hides the screen after signing in and announces it', async () => {
  api.getAuthStatus.mockResolvedValue({ loginEnabled: true, authenticated: false });
  const announced = vi.fn();
  window.addEventListener('nanowiki:signed-in', announced);
  renderGate();
  fireEvent.click(await screen.findByRole('button', { name: /sign in with passkey/i }));
  expect(await screen.findByText('wiki app')).toBeInTheDocument();
  expect(signInWithPasskey).toHaveBeenCalled();
  expect(announced).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /sign in with passkey/i })).toBeNull();
  window.removeEventListener('nanowiki:signed-in', announced);
});

it('shows why a sign-in failed', async () => {
  api.getAuthStatus.mockResolvedValue({ loginEnabled: true, authenticated: false });
  signInWithPasskey.mockRejectedValueOnce(new Error('This passkey belongs to wiki.example.com.'));
  renderGate();
  fireEvent.click(await screen.findByRole('button', { name: /sign in with passkey/i }));
  expect(await screen.findByText(/belongs to wiki\.example\.com/)).toBeInTheDocument();
});
