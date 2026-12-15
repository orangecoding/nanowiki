/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, it, expect, beforeEach, afterEach, describe } from 'vitest';

vi.mock('../../src/api.js', () => ({
  getSettings: vi.fn(),
  setLoginEnabled: vi.fn().mockResolvedValue({}),
  updateMcpSettings: vi.fn(),
  getMcpToken: vi.fn().mockResolvedValue('nw_secret'),
  rotateMcpToken: vi.fn().mockResolvedValue('nw_rotated'),
  deletePasskey: vi.fn().mockResolvedValue(null),
  signOut: vi.fn().mockResolvedValue(null),
}));

const supported = { value: true };
vi.mock('../../src/utils/passkeys.js', () => ({
  passkeysSupported: () => supported.value,
  createPasskey: vi.fn().mockResolvedValue({}),
  signInWithPasskey: vi.fn().mockResolvedValue(undefined),
  suggestPasskeyName: () => 'Mac',
  describePasskeyError: (error) => error.message,
}));

const api = await import('../../src/api.js');
const { SettingsPage } = await import('../../src/components/SettingsPage.jsx');

const TOOLS = [
  ['list_pages', 'read', true],
  ['read_page', 'read', true],
  ['search_pages', 'read', true],
  ['create_page', 'write', false],
  ['update_page', 'write', false],
].map(([name, access, enabled]) => ({ name, title: name, description: `${name} tool`, access, enabled }));

function settings({ login = false, mcp = false, passkeys = [], currentPasskeyId = null } = {}) {
  return {
    login: { enabled: login },
    mcp: { enabled: mcp, tools: TOOLS },
    passkeys,
    currentPasskeyId,
    rpId: 'localhost',
  };
}

const passkey = (id, rpId = 'localhost') => ({ id, name: `Key ${id}`, rpId, createdAt: 1, lastUsedAt: null });

let showConfirm, showPrompt, onError;

function renderPage(data) {
  api.getSettings.mockResolvedValue(data);
  return render(<SettingsPage showConfirm={showConfirm} showPrompt={showPrompt} onError={onError} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  supported.value = true;
  showConfirm = vi.fn().mockResolvedValue(true);
  showPrompt = vi.fn().mockResolvedValue('Mac');
  onError = vi.fn();
});

it('shows the warning only with MCP on and Login off', async () => {
  const { unmount } = renderPage(settings({ mcp: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/MCP is on while login is off/);
  unmount();
  renderPage(settings({ mcp: true, login: true, passkeys: [passkey('a')] }));
  await screen.findByRole('switch', { name: 'MCP server' });
  expect(screen.queryByRole('alert')).toBeNull();
});

it('masks the token until Show', async () => {
  renderPage(settings({ mcp: true }));
  await screen.findByRole('switch', { name: 'MCP server' });
  expect(screen.queryByText('nw_secret')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(await screen.findByText('nw_secret')).toBeInTheDocument();
});

it('rotate asks first', async () => {
  renderPage(settings({ mcp: true }));
  await screen.findByRole('switch', { name: 'MCP server' });
  showConfirm.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
  await waitFor(() => expect(showConfirm).toHaveBeenCalledTimes(1));
  expect(api.rotateMcpToken).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
  expect(await screen.findByText('nw_rotated')).toBeInTheDocument();
  expect(showConfirm).toHaveBeenLastCalledWith(expect.stringMatching(/Connected clients stop working/), 'Rotate');
});

it('turning a write tool on sends only that tool', async () => {
  api.updateMcpSettings.mockResolvedValue({ enabled: false, tools: TOOLS });
  renderPage(settings());
  fireEvent.click(await screen.findByRole('switch', { name: 'create_page' }));
  await waitFor(() => expect(api.updateMcpSettings).toHaveBeenCalledWith({ tools: { create_page: true } }));
});

it('disables the Login switch without passkey support', async () => {
  supported.value = false;
  renderPage(settings());
  expect(await screen.findByRole('switch', { name: 'Login' })).toBeDisabled();
  expect(screen.getByText(/Passkeys need HTTPS or localhost/)).toBeInTheDocument();
});

it('disables Remove for the last passkey of this host while Login is on', async () => {
  renderPage(
    settings({ login: true, passkeys: [passkey('a'), passkey('b', 'wiki.example.com')], currentPasskeyId: 'a' }),
  );
  const removes = await screen.findAllByRole('button', { name: /^Remove/ });
  expect(removes[0]).toBeDisabled();
  expect(removes[1]).toBeEnabled();
});

it('switching Login on creates the first passkey before turning it on', async () => {
  api.getSettings.mockResolvedValueOnce(settings());
  renderPage(settings());
  fireEvent.click(await screen.findByRole('switch', { name: 'Login' }));
  await waitFor(() => expect(api.setLoginEnabled).toHaveBeenCalledWith(true));
  const { createPasskey } = await import('../../src/utils/passkeys.js');
  expect(showPrompt).toHaveBeenCalledWith(expect.any(String), 'Mac');
  expect(createPasskey).toHaveBeenCalledWith('Mac');
});

it('loads again after signing in when the first load was refused', async () => {
  api.getSettings.mockRejectedValueOnce(Object.assign(new Error('Login required'), { status: 401 }));
  renderPage(settings());
  await waitFor(() => expect(onError).toHaveBeenCalled());
  window.dispatchEvent(new Event('nanowiki:signed-in'));
  expect(await screen.findByRole('switch', { name: 'Login' })).toBeInTheDocument();
});

it('shows the Claude Code command with the token masked until Show', async () => {
  renderPage(settings({ mcp: true }));
  const endpoint = `${window.location.origin}/mcp`;
  expect(
    await screen.findByText(
      `claude mcp add --transport http nanowiki ${endpoint} --header "Authorization: Bearer nw_${'•'.repeat(24)}"`,
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(
    await screen.findByText(
      `claude mcp add --transport http nanowiki ${endpoint} --header "Authorization: Bearer nw_secret"`,
    ),
  ).toBeInTheDocument();
});

describe('copying', () => {
  afterEach(() => {
    delete navigator.clipboard;
    delete globalThis.ClipboardItem;
  });

  it('copies the Claude Code command with the real token', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage(settings({ mcp: true }));
    await screen.findByRole('switch', { name: 'MCP server' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy Claude Code command' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        `claude mcp add --transport http nanowiki ${window.location.origin}/mcp --header "Authorization: Bearer nw_secret"`,
      ),
    );
  });

  it('explains that copying needs HTTPS when the browser has no clipboard', async () => {
    renderPage(settings({ mcp: true }));
    await screen.findByRole('switch', { name: 'MCP server' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[1]);
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/needs HTTPS or localhost/));
  });

  it('starts the clipboard write inside the click, before the token arrives (Safari)', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText: vi.fn() }, configurable: true });
    globalThis.ClipboardItem = class {
      constructor(items) {
        this.items = items;
      }
    };
    renderPage(settings({ mcp: true }));
    await screen.findByRole('switch', { name: 'MCP server' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[1]);
    expect(write).toHaveBeenCalledTimes(1);
    const blob = await write.mock.calls[0][0][0].items['text/plain'];
    expect(await blob.text()).toBe('nw_secret');
  });
});
