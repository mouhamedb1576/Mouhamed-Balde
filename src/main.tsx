import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { applyAppTheme, getStoredTheme } from './utils/theme.ts';

applyAppTheme(getStoredTheme());

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloadedForNewSw = false;
  if (hadController) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hasReloadedForNewSw) return;
      hasReloadedForNewSw = true;
      window.location.reload();
    });
  }

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      // Notify UI gracefully instead of forcing a mid-form page reload
      window.dispatchEvent(
        new CustomEvent('sw-update-available', {
          detail: {
            applyUpdate: () => {
              updateSW(true);
            },
          },
        })
      );
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const notifyWaiting = () => {
        if (registration.waiting) {
          window.dispatchEvent(
            new CustomEvent('sw-update-available', {
              detail: {
                applyUpdate: () => {
                  updateSW(true);
                },
              },
            })
          );
        }
      };
      const checkUpdate = () => {
        registration.update().catch(() => {});
      };
      notifyWaiting();
      checkUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkUpdate();
          notifyWaiting();
        }
      });
      window.addEventListener('focus', () => {
        checkUpdate();
        notifyWaiting();
      });
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
