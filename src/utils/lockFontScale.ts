const PROBE_BASE_PX = 100;
const MIN_SCALE = 0.5;
const MAX_SCALE = 1.6;
const TOLERANCE_PX = 1;

/**
 * Computes the inverse compensation ratio when a mobile browser/WebView multiplies
 * CSS font-size values (Android textZoom / Samsung Internet font scaling).
 * Returns 1 when font scaling is already at the default 100%.
 */
export function computeFontZoomCompensation(measuredProbePx: number): number {
  if (!Number.isFinite(measuredProbePx) || measuredProbePx <= 0) {
    return 1;
  }
  if (Math.abs(measuredProbePx - PROBE_BASE_PX) < TOLERANCE_PX) {
    return 1;
  }
  const raw = PROBE_BASE_PX / measuredProbePx;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(raw * 10000) / 10000));
}

function measureRenderedFontScale(): number {
  if (typeof document === 'undefined' || !document.body) return 1;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.textContent = 'أ';
  probe.style.position = 'fixed';
  probe.style.top = '-9999px';
  probe.style.left = '-9999px';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.fontSize = `${PROBE_BASE_PX}px`;
  probe.style.lineHeight = '1';
  probe.style.webkitTextSizeAdjust = '100%';
  (probe.style as CSSStyleDeclaration & { textSizeAdjust?: string }).textSizeAdjust = '100%';

  document.body.appendChild(probe);
  const computedPx = Number.parseFloat(window.getComputedStyle(probe).fontSize);
  probe.remove();

  return computeFontZoomCompensation(computedPx);
}

/**
 * Locks the app's rendered text size against mobile OS font scaling / textZoom
 * without altering layout spacing, heights, or icons.
 */
export function applyFontScaleLock(): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  let rafId: number | null = null;

  const sync = () => {
    rafId = null;
    if (!document.body) return;
    const scale = measureRenderedFontScale();
    if (scale === 1) {
      root.removeAttribute('data-font-zoom-locked');
      root.style.removeProperty('--app-font-scale');
    } else {
      root.style.setProperty('--app-font-scale', String(scale));
      root.setAttribute('data-font-zoom-locked', 'true');
    }
  };

  const scheduleSync = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(sync);
  };

  sync();

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      scheduleSync();
    }
  };

  window.addEventListener('resize', scheduleSync);
  window.addEventListener('orientationchange', scheduleSync);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', scheduleSync);
    window.removeEventListener('orientationchange', scheduleSync);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
