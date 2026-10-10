import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { SessionProvider } from './session';
import { LocalProvider } from './local';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('missing root element');
createRoot(root).render(
  <StrictMode>
    <SessionProvider>
      <LocalProvider>
        <App />
      </LocalProvider>
    </SessionProvider>
  </StrictMode>
);
