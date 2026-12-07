import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
// After the Inter import: takes over ₹ so the 85 KB latin-ext file isn't needed (see the file).
import './styles/fonts.css';
import './styles/bill.css';
import App from './App';
import { registerSW } from './registerSW';
import { beginSessionRestore } from './api/http';

// Start the session refresh now, not after first render: every request waits for this token.
beginSessionRestore();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerSW();
