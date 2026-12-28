import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { applyAppTheme, getStoredTheme } from './utils/theme.ts';

applyAppTheme(getStoredTheme());

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let userRequestedSwUpdate = false;
  let hasReloadedForNewSw = false;
  let lastUpdateCheckMs = 0;
  let swRegistration: ServiceWorkerRegistration | undefined;
  const notifiedWorkers = new WeakSet<ServiceWorker>();
  let fallbackNotified = false;

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      dispatchUpdateBanner(swRegistration?.waiting ?? null);
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      swRegistration = registration;

      const checkUpdate = (force = false) => {
        const now = Date.now();
        if (!force && now - lastUpdateCheckMs < 60_000) return;
        lastUpdateCheckMs = now;
        registration.update().catch(() => {});
      };

      const notifyWaiting = () => {
        if (registration.waiting) {
          dispatchUpdateBanner(registration.waiting);
        }
      };

      notifyWaiting();
      checkUpdate(true);

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            dispatchUpdateBanner(registration.waiting ?? installing);
          }
        });
      });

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
      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          checkUpdate();
        }
      }, 10 * 60_000);
    },
  });

  const dispatchUpdateBanner = (worker: ServiceWorker | null) => {
    if (worker) {
      if (notifiedWorkers.has(worker)) return;
      notifiedWorkers.add(worker);
    } else {
      if (fallbackNotified) return;
      fallbackNotified = true;
    }

    window.dispatchEvent(
      new CustomEvent('sw-update-available', {
        detail: {
          applyUpdate: () => {
            userRequestedSwUpdate = true;
            updateSW(true);
            // Safety reload only if user explicitly asked to update and controllerchange didn't fire
            window.setTimeout(() => {
              if (!hasReloadedForNewSw && userRequestedSwUpdate) {
                hasReloadedForNewSw = true;
                window.location.reload();
              }
            }, 1500);
          },
        },
      })
    );
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Never interrupt an active session with a surprise reload — only reload after user taps "Actualiser"
    if (!userRequestedSwUpdate || hasReloadedForNewSw) return;
    hasReloadedForNewSw = true;
    window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
