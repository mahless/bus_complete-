import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { applyFontScaleLock } from './utils/lockFontScale.ts';
import './index.css';

// Prevent mobile OS font-size / textZoom settings from distorting the UI
applyFontScaleLock();

// Clean up any stale Vite dev service workers from earlier sessions
if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        const scriptUrl = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
        if (scriptUrl.includes('dev-sw')) {
          void reg.unregister();
        }
      }
    })
    .catch(() => {
      // Ignore in restricted iframe contexts
    });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
