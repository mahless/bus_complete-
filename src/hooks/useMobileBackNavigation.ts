import { useEffect, useRef } from 'react';
import type { RoomPhase } from '../engine/types.ts';

export type BackNavView = 'home' | 'history' | 'room';

const GUARD_KEY = '__autobusGuard';
const EXIT_WINDOW_MS = 2500;

interface OverlayEntry {
  id: string;
  onClose: () => void;
}

// Global LIFO stack for open modals/overlays so any modal can be closed by the mobile Back button
const overlayStack: OverlayEntry[] = [];
const overlayOpenListeners = new Set<() => void>();

export function getGuardState(): Record<string, string> {
  return { [GUARD_KEY]: 'app' };
}

function registerOverlay(id: string, onClose: () => void): void {
  const existingIdx = overlayStack.findIndex((e) => e.id === id);
  if (existingIdx !== -1) {
    overlayStack.splice(existingIdx, 1);
  }
  overlayStack.push({ id, onClose });
  for (const listener of overlayOpenListeners) {
    listener();
  }
}

function unregisterOverlay(id: string): void {
  const idx = overlayStack.findIndex((e) => e.id === id);
  if (idx !== -1) {
    overlayStack.splice(idx, 1);
  }
}

/**
 * Registers an open modal/overlay with the mobile hardware Back button stack.
 * When the user presses Back, the topmost open overlay is closed first.
 */
export function useRegisterBackOverlay(isOpen: boolean, onClose: () => void): void {
  const idRef = useRef<string>(`overlay_${Math.random().toString(36).slice(2, 10)}`);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const id = idRef.current;
    if (isOpen) {
      registerOverlay(id, () => onCloseRef.current());
    } else {
      unregisterOverlay(id);
    }
    return () => {
      unregisterOverlay(id);
    };
  }, [isOpen]);
}

interface UseMobileBackNavigationOptions {
  view: BackNavView;
  hasRoom: boolean;
  roomPhase: RoomPhase | null;
  onCloseHistory: () => void;
  onLeaveRoom: () => void;
  onOpenLeaveConfirm: () => void;
  onShowExitPrompt: (message: string) => void;
}

export function useMobileBackNavigation(options: UseMobileBackNavigationOptions): void {
  const optsRef = useRef(options);
  optsRef.current = options;

  const exitArmedRef = useRef(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const guardInitializedRef = useRef(false);

  const pushGuard = () => {
    try {
      window.history.pushState(getGuardState(), '', window.location.href);
    } catch {
      // Ignore in restricted history environments
    }
  };

  const disarmExitAndRearmGuard = () => {
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (exitArmedRef.current) {
      exitArmedRef.current = false;
      pushGuard();
    }
  };

  // Initialize base + sentinel history entry once on mount
  useEffect(() => {
    if (!guardInitializedRef.current) {
      guardInitializedRef.current = true;
      try {
        if (window.history.state?.[GUARD_KEY] !== 'app') {
          window.history.replaceState({ [GUARD_KEY]: 'base' }, '', window.location.href);
          window.history.pushState(getGuardState(), '', window.location.href);
        }
      } catch {
        // Ignore in restricted history environments
      }
    }

    const onOverlayOpened = () => {
      disarmExitAndRearmGuard();
    };
    overlayOpenListeners.add(onOverlayOpened);

    const handlePopState = () => {
      // 1. Close topmost open modal/overlay first
      if (overlayStack.length > 0) {
        const top = overlayStack[overlayStack.length - 1];
        disarmExitAndRearmGuard();
        top.onClose();
        pushGuard();
        return;
      }

      const current = optsRef.current;

      // 2. Step back from History screen to Room or Home
      if (current.view === 'history') {
        disarmExitAndRearmGuard();
        current.onCloseHistory();
        pushGuard();
        return;
      }

      // 3. Step back from Room screen
      if (current.view === 'room' && current.hasRoom) {
        disarmExitAndRearmGuard();
        if (current.roomPhase === 'playing' || current.roomPhase === 'reviewing') {
          current.onOpenLeaveConfirm();
        } else {
          current.onLeaveRoom();
        }
        pushGuard();
        return;
      }

      // 4. On Home screen: Double-back-to-exit flow
      if (!exitArmedRef.current) {
        exitArmedRef.current = true;
        current.onShowExitPrompt('اضغط مرة أخرى لإغلاق التطبيق');

        if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
        exitTimerRef.current = setTimeout(() => {
          exitTimerRef.current = null;
          if (exitArmedRef.current) {
            exitArmedRef.current = false;
            pushGuard();
          }
        }, EXIT_WINDOW_MS);
        // Leave history pointer on 'base' so a second back press within EXIT_WINDOW_MS
        // natively pops past the app / closes the standalone PWA.
        return;
      }

      // Second Back press while armed: clean up timer and allow exit
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      exitArmedRef.current = false;
      try {
        window.close();
      } catch {
        // Browser handles navigating back out natively
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      overlayOpenListeners.delete(onOverlayOpened);
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  // If user navigates away from Home while exit-confirm was armed, disarm and re-push sentinel
  useEffect(() => {
    if (options.view !== 'home') {
      disarmExitAndRearmGuard();
    }
  }, [options.view]);
}
