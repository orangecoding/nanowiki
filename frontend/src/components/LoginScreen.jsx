/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState } from 'react';
import { BrandMark } from './Icon.jsx';
import { describeSignInError, passkeysSupported, signInWithPasskey } from '../utils/passkeys.js';

export function LoginScreen({ onSignedIn }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const supported = passkeysSupported();

  const handleSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithPasskey();
      onSignedIn();
    } catch (err) {
      setError(describeSignInError(err));
      setBusy(false);
    }
  };

  return (
    <div className="login" role="dialog" aria-modal="true" aria-labelledby="login-title">
      <div className="login__card">
        <BrandMark size={48} radius={12} />
        <h1 id="login-title" className="login__title">
          Sign in to NanoWiki
        </h1>
        {/* Takes the focus, so typing stops going into the editor underneath */}
        <button
          className="btn btn--primary login__button"
          onClick={handleSignIn}
          disabled={busy || !supported}
          autoFocus
        >
          {busy ? 'Waiting for passkey…' : 'Sign in with passkey'}
        </button>
        {!supported && (
          <p className="login__hint">Passkeys need HTTPS or localhost. Open NanoWiki by its domain name over HTTPS.</p>
        )}
        {error && (
          <p className="login__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
