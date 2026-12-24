import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Yangi versiya o'rnatilgandan keyin eski ochiq sahifa yangi faylni topa olmasa
// (masalan PDF tugmasi), sahifa bir marta o'zi yangilanadi.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'mp.reloadedForUpdate';
  if (sessionStorage.getItem(key) === String(Math.floor(Date.now() / 60000))) return;
  sessionStorage.setItem(key, String(Math.floor(Date.now() / 60000)));
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
