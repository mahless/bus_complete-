import { registerSW } from 'virtual:pwa-register';
import {
  canAutoReloadSafely,
  isNewerBuildVersion,
  shouldTriggerReloadForVersion,
} from './appUpdaterLogic.ts';

const RELOAD_GUARD_KEY = 'autobus_reloaded_version_v1';
const UPDATE_CHECK_INTERVAL_MS = 60_000;

export interface AppUpdaterCallbacks {
  onUpdateReady: (version: string) => void;
  onApplyingUpdate: () => void;
}

export interface AppUpdaterHandle {
  setCurrentRoomPhase: (phase: string | null) => void;
  applyPendingUpdate: () => Promise<void>;
  checkNow: () => Promise<void>;
  dispose: () => void;
}

function getCurrentBuildVersion(): string {
  try {
    return typeof __APP_BUILD_VERSION__ === 'string' ? __APP_BUILD_VERSION__ : 'dev';
  } catch {
    return 'dev';
  }
}

function readReloadGuard(): string | null {
  try {
    return sessionStorage.getItem(RELOAD_GUARD_KEY);
  } catch {
    return null;
  }
}

function writeReloadGuard(version: string): void {
  try {
    sessionStorage.setItem(RELOAD_GUARD_KEY, version);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

async function clearRuntimeCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch {
    // Ignore cache clear failures
  }
}

/**
 * Keeps every connected browser and installed PWA on the latest deployed version automatically:
 * - Immediately checks Service Worker AND /version.json on load, `online` reconnect,
 *   `visibilitychange`, `focus`, `pageshow`, and every 60s while visible & online.
 * - Reloads automatically on idle screens (`home`, `lobby`, `results`, `finished`) without
 *   interrupting active rounds (`playing` / `reviewing`).
 * - Defers update cleanly with a 1-tap banner during active rounds and auto-applies as soon
 *   as the round finishes.
 */
export function initAppAutoUpdater(callbacks: AppUpdaterCallbacks): AppUpdaterHandle {
  if (typeof window === 'undefined') {
    return {
      setCurrentRoomPhase: () => {},
      applyPendingUpdate: async () => {},
      checkNow: async () => {},
      dispose: () => {},
    };
  }

  const currentVersion = getCurrentBuildVersion();
  let roomPhase: string | null = null;
  let pendingVersion: string | null = null;
  let applying = false;
  let checking = false;
  let disposed = false;
  let swRegistration: ServiceWorkerRegistration | null = null;
  let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
  let hadControllerOnLoad =
    'serviceWorker' in navigator ? Boolean(navigator.serviceWorker.controller) : false;

  const performReload = async (targetVersion: string): Promise<void> => {
    if (disposed || applying) return;
    if (!shouldTriggerReloadForVersion(targetVersion, readReloadGuard())) {
      return;
    }
    applying = true;
    writeReloadGuard(targetVersion);
    callbacks.onApplyingUpdate();

    try {
      await clearRuntimeCaches();
      if (updateSWFn && swRegistration?.waiting) {
        await updateSWFn(true);
        // Fallback reload in case browser does not fire controllerchange promptly
        window.setTimeout(() => {
          if (!disposed) {
            window.location.reload();
          }
        }, 1200);
        return;
      }
      if (swRegistration?.waiting) {
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(() => {
          if (!disposed) {
            window.location.reload();
          }
        }, 1200);
        return;
      }
    } catch {
      // Proceed straight to reload
    }

    window.location.reload();
  };

  const handleDetectedUpdate = (detectedVersion: string): void => {
    if (disposed || applying) return;
    if (!shouldTriggerReloadForVersion(detectedVersion, readReloadGuard())) {
      return;
    }
    pendingVersion = detectedVersion;

    if (canAutoReloadSafely(roomPhase)) {
      void performReload(detectedVersion);
    } else {
      callbacks.onUpdateReady(detectedVersion);
    }
  };

  const checkVersionJson = async (): Promise<void> => {
    if (disposed || applying || checking) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    checking = true;
    try {
      // Also nudge the Service Worker to check immediately when online
      if (swRegistration) {
        void swRegistration.update().catch(() => {});
      }

      const res = await fetch(`/version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) return;
      const payload = (await res.json()) as { version?: unknown };
      const remoteVersion = typeof payload?.version === 'string' ? payload.version : '';
      if (isNewerBuildVersion(currentVersion, remoteVersion)) {
        handleDetectedUpdate(remoteVersion);
      }
    } catch {
      // Offline or transient network blip; will re-check immediately on next `online` event
    } finally {
      checking = false;
    }
  };

  const onControllerChange = () => {
    if (!hadControllerOnLoad) {
      hadControllerOnLoad = true;
      return;
    }
    const targetVersion = pendingVersion || `sw-${Date.now()}`;
    if (canAutoReloadSafely(roomPhase)) {
      void performReload(targetVersion);
    } else {
      pendingVersion = targetVersion;
      callbacks.onUpdateReady(targetVersion);
    }
  };

  // Register production Service Worker with immediate update checks
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    try {
      updateSWFn = registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          if (disposed || !registration) return;
          swRegistration = registration;
          void registration.update().catch(() => {});
        },
        onNeedRefresh() {
          if (disposed) return;
          void checkVersionJson().then(() => {
            if (!pendingVersion) {
              handleDetectedUpdate(`sw-${Date.now()}`);
            }
          });
        },
      });
    } catch {
      // Ignore SW registration failures in restricted browser environments
    }
  }

  const handleWakeCheck = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void checkVersionJson();
  };

  const handlePageShow = (e: PageTransitionEvent) => {
    if (e.persisted) {
      void checkVersionJson();
    }
  };

  window.addEventListener('online', handleWakeCheck);
  window.addEventListener('focus', handleWakeCheck);
  window.addEventListener('pageshow', handlePageShow);
  document.addEventListener('visibilitychange', handleWakeCheck);

  // Initial check shortly after boot so launch is never blocked
  const bootTimer = window.setTimeout(() => {
    void checkVersionJson();
  }, 500);

  // Periodic background check while app is open, visible, and online (zero Firestore usage)
  const intervalId = window.setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine !== false) {
      void checkVersionJson();
    }
  }, UPDATE_CHECK_INTERVAL_MS);

  return {
    setCurrentRoomPhase(nextPhase: string | null) {
      roomPhase = nextPhase;
      // The moment a round finishes (leaving playing/reviewing), apply any waiting update seamlessly
      if (pendingVersion && canAutoReloadSafely(roomPhase)) {
        void performReload(pendingVersion);
      }
    },
    async applyPendingUpdate() {
      if (pendingVersion) {
        await performReload(pendingVersion);
        return;
      }
      await checkVersionJson();
    },
    checkNow: checkVersionJson,
    dispose() {
      disposed = true;
      window.clearTimeout(bootTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleWakeCheck);
      window.removeEventListener('focus', handleWakeCheck);
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleWakeCheck);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    },
  };
}
