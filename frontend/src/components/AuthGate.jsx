/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useEffect, useState } from 'react';
import { getAuthStatus, setUnauthorizedHandler } from '../api.js';
import { LoginScreen } from './LoginScreen.jsx';

/**
 * Shows the login screen while Login is on and this browser has no session. Before the app was
 * ever shown it takes the whole page; when a session ends later (401) it lies over the app, so
 * unsaved edits survive and are saved again after signing in.
 */
export function AuthGate({ children }) {
  // null while loading, then { appShown, needsLogin }
  const [state, setState] = useState(null);

  useEffect(() => {
    setUnauthorizedHandler(() => setState((prev) => ({ appShown: prev?.appShown ?? false, needsLogin: true })));
    getAuthStatus()
      .then(({ loginEnabled, authenticated }) => {
        const needsLogin = loginEnabled && !authenticated;
        setState({ appShown: !needsLogin, needsLogin });
      })
      .catch(() => setState({ appShown: true, needsLogin: false }));
    return () => setUnauthorizedHandler(null);
  }, []);

  if (!state) return null;

  const handleSignedIn = () => {
    setState({ appShown: true, needsLogin: false });
    window.dispatchEvent(new Event('nanowiki:signed-in'));
  };

  return (
    <>
      {state.appShown && children}
      {state.needsLogin && <LoginScreen onSignedIn={handleSignedIn} />}
    </>
  );
}
