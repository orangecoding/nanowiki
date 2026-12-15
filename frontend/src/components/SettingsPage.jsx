/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useCallback, useEffect, useState } from 'react';
import { Icon } from './Icon.jsx';
import {
  deletePasskey,
  getMcpToken,
  getSettings,
  rotateMcpToken,
  setLoginEnabled,
  signOut,
  updateMcpSettings,
} from '../api.js';
import {
  createPasskey,
  describePasskeyError,
  passkeysSupported,
  signInWithPasskey,
  suggestPasskeyName,
} from '../utils/passkeys.js';

const MASKED_TOKEN = `nw_${'•'.repeat(24)}`;
const formatDate = (ms) => new Date(ms).toLocaleDateString();

function Switch({ label, checked, disabled, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${checked ? ' on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__knob" />
    </button>
  );
}

// Safari allows a clipboard write only inside the click itself, so the write starts right away and a
// ClipboardItem waits for a value still being fetched. Plain HTTP has no clipboard at all.
function writeToClipboard(getValue) {
  if (!navigator.clipboard) throw new Error('this needs HTTPS or localhost. Click Show and copy the text by hand.');
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) {
    return Promise.resolve(getValue()).then((value) => navigator.clipboard.writeText(value));
  }
  const blob = Promise.resolve(getValue()).then((value) => new Blob([value], { type: 'text/plain' }));
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
}

function CopyButton({ label, getValue, onError }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await writeToClipboard(getValue);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      onError(`Could not copy: ${err.message}`);
    }
  };
  return (
    <button className="btn btn--sm" aria-label={label} onClick={copy}>
      <Icon name={copied ? 'check' : 'copy'} size={14} />
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export function SettingsPage({ showConfirm, showPrompt, onError }) {
  const [data, setData] = useState(null);
  const [token, setToken] = useState(null);
  const [tokenShown, setTokenShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const supported = passkeysSupported();

  const reload = useCallback(
    () =>
      getSettings()
        .then(setData)
        .catch((err) => onError(`Could not load settings: ${err.message}`)),
    [onError],
  );

  useEffect(() => {
    reload();
    // A load refused with 401 shows the login overlay; load again once signed back in
    window.addEventListener('nanowiki:signed-in', reload);
    return () => window.removeEventListener('nanowiki:signed-in', reload);
  }, [reload]);

  // Every action shows its failure in plain words and leaves the page as the server has it
  const run = async (action) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      onError(describePasskeyError(err));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="sp" />;

  const { login, mcp, passkeys, currentPasskeyId, rpId } = data;
  const hostPasskeys = passkeys.filter((p) => p.rpId === rpId);
  const current = passkeys.find((p) => p.id === currentPasskeyId);

  // Switching on needs a session from a passkey of this host; get one first so the switch cannot lock out
  const toggleLogin = (enabled) =>
    run(async () => {
      if (enabled && current?.rpId !== rpId) {
        if (hostPasskeys.length === 0) {
          const name = await showPrompt('Name for your first passkey', suggestPasskeyName());
          if (!name) return;
          await createPasskey(name);
        } else {
          await signInWithPasskey();
        }
      }
      await setLoginEnabled(enabled);
      await reload();
    });

  const addPasskey = () =>
    run(async () => {
      const name = await showPrompt('Name for the new passkey', suggestPasskeyName());
      if (!name) return;
      await createPasskey(name);
      await reload();
    });

  const removePasskey = (passkey) =>
    run(async () => {
      if (!(await showConfirm(`Remove the passkey "${passkey.name}"? It can no longer sign in.`, 'Remove'))) return;
      await deletePasskey(passkey.id);
      await reload();
    });

  const handleSignOut = () =>
    run(async () => {
      await signOut();
      window.location.reload();
    });

  const updateMcp = (patch) =>
    run(async () => {
      const next = await updateMcpSettings(patch);
      setData((prev) => ({ ...prev, mcp: next }));
    });

  const currentToken = async () => token ?? (await getMcpToken().then((t) => (setToken(t), t)));

  const toggleToken = () =>
    run(async () => {
      if (!tokenShown) await currentToken();
      setTokenShown((shown) => !shown);
    });

  const rotate = () =>
    run(async () => {
      const ok = await showConfirm(
        'Rotate the MCP token? Connected clients stop working until they get the new one.',
        'Rotate',
      );
      if (!ok) return;
      setToken(await rotateMcpToken());
      setTokenShown(true);
    });

  const lastForHost = (passkey) => login.enabled && passkey.rpId === rpId && hostPasskeys.length === 1;
  const endpoint = `${window.location.origin}/mcp`;
  const claudeCommand = (value) =>
    `claude mcp add --transport http nanowiki ${endpoint} --header "Authorization: Bearer ${value}"`;
  const readTools = mcp.tools.filter((tool) => tool.access === 'read');
  const writeTools = mcp.tools.filter((tool) => tool.access === 'write');

  const toolRow = (tool) => (
    <li key={tool.name} className="sp-row">
      <div className="sp-row__main">
        <code className="sp-row__name">{tool.name}</code>
        <span className="sp-row__meta">{tool.description}</span>
      </div>
      <Switch
        label={tool.name}
        checked={tool.enabled}
        disabled={busy}
        onChange={(enabled) => updateMcp({ tools: { [tool.name]: enabled } })}
      />
    </li>
  );

  return (
    <div className="sp">
      <h1 className="sp__title">Settings</h1>

      <section className="sp-card" aria-labelledby="sp-login">
        <div className="sp-card__head">
          <div>
            <h2 id="sp-login" className="sp-card__title">
              Login
            </h2>
            <p className="sp-card__sub">
              Sign in with a passkey. While on, every page, file and live update needs a session.
            </p>
          </div>
          <Switch label="Login" checked={login.enabled} disabled={busy || !supported} onChange={toggleLogin} />
        </div>
        {!supported && (
          <p className="sp-note">
            <Icon name="info" size={14} />
            Passkeys need HTTPS or localhost. Open NanoWiki by its domain name over HTTPS.
          </p>
        )}

        <div className="sp-sub">Passkeys</div>
        {passkeys.length === 0 ? (
          <p className="sp-empty">No passkeys yet.</p>
        ) : (
          <ul className="sp-list">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="sp-row">
                <div className="sp-row__main">
                  <span className="sp-row__name">
                    {passkey.name}
                    {passkey.id === currentPasskeyId && <span className="sp-tag">current session</span>}
                  </span>
                  <span className="sp-row__meta">
                    {passkey.rpId} · added {formatDate(passkey.createdAt)} ·{' '}
                    {passkey.lastUsedAt ? `last used ${formatDate(passkey.lastUsedAt)}` : 'never used'}
                  </span>
                </div>
                <button
                  className="btn btn--sm"
                  aria-label={`Remove ${passkey.name}`}
                  disabled={busy || lastForHost(passkey)}
                  title={
                    lastForHost(passkey)
                      ? 'The last passkey for this address stays while Login is on.'
                      : 'Remove this passkey'
                  }
                  onClick={() => removePasskey(passkey)}
                >
                  <Icon name="trash" size={14} />
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="sp-actions">
          <button className="btn" onClick={addPasskey} disabled={busy || !supported}>
            <Icon name="plus" size={14} />
            Add passkey
          </button>
          {current && (
            <button className="btn" onClick={handleSignOut} disabled={busy}>
              Sign out
            </button>
          )}
        </div>
      </section>

      <section className="sp-card" aria-labelledby="sp-mcp">
        <div className="sp-card__head">
          <div>
            <h2 id="sp-mcp" className="sp-card__title">
              MCP server
            </h2>
            <p className="sp-card__sub">
              Lets AI agents such as Claude Code read your pages and, if you allow it, write them.
            </p>
          </div>
          <Switch
            label="MCP server"
            checked={mcp.enabled}
            disabled={busy}
            onChange={(enabled) => {
              setToken(null);
              setTokenShown(false);
              updateMcp({ enabled });
            }}
          />
        </div>

        {mcp.enabled && !login.enabled && (
          <div className="sp-warn" role="alert">
            <Icon name="warn" size={16} />
            <p>
              MCP is on while login is off. Anyone who can reach this wiki can open this page, copy the token and use
              the tools. Only run it like this on your own machine.
            </p>
          </div>
        )}

        {mcp.enabled && (
          <dl className="sp-fields">
            <div className="sp-field">
              <dt>Endpoint</dt>
              <dd>
                <code className="sp-code">{endpoint}</code>
                <CopyButton getValue={() => endpoint} onError={onError} />
              </dd>
            </div>
            <div className="sp-field">
              <dt>Token</dt>
              <dd>
                <code className="sp-code">{tokenShown && token ? token : MASKED_TOKEN}</code>
                <button className="btn btn--sm" onClick={toggleToken} disabled={busy}>
                  {tokenShown ? 'Hide' : 'Show'}
                </button>
                <CopyButton getValue={currentToken} onError={onError} />
                <button className="btn btn--sm" onClick={rotate} disabled={busy}>
                  Rotate
                </button>
              </dd>
            </div>
            <div className="sp-field">
              <dt>Claude Code</dt>
              <dd>
                <code className="sp-code">{claudeCommand(tokenShown && token ? token : MASKED_TOKEN)}</code>
                <CopyButton
                  label="Copy Claude Code command"
                  getValue={async () => claudeCommand(await currentToken())}
                  onError={onError}
                />
              </dd>
            </div>
          </dl>
        )}

        <div className="sp-sub">Read tools</div>
        <ul className="sp-list">{readTools.map(toolRow)}</ul>
        <div className="sp-sub">
          Write tools <span className="sp-sub__note">Change files on disk</span>
        </div>
        <ul className="sp-list">{writeTools.map(toolRow)}</ul>
      </section>
    </div>
  );
}
