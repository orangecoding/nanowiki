/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { AuthGate } from './components/AuthGate.jsx';

createRoot(document.getElementById('root')).render(
  <AuthGate>
    <App />
  </AuthGate>,
);
