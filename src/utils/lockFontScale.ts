const PX_PROBE_BASE = 100;
const REM_PROBE_UNITS = 10;
const DESIGN_ROOT_PX = 16;
const MIN_SCALE = 0.4;
const MAX_SCALE = 2;
const TOLERANCE_PX = 0.5;

/**
 * Computes the inverse compensation ratio when a mobile browser/WebView multiplies
 * CSS px font-size values (Android textZoom / Samsung Internet font scaling).
 * Returns 1 when font scaling is already at the default 100%.
 */
export function computeFontZoomCompensation(measuredProbePx: number): number {
  if (!Number.isFinite(measuredProbePx) || measuredProbePx <= 0) {
    return 1;
  }
  if (Math.abs(measuredProbePx - PX_PROBE_BASE) < TOLERANCE_PX) {
    return 1;
  }
  const raw = PX_PROBE_BASE / measuredProbePx;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(raw * 10000) / 10000));
}

/**
 * Computes the inverse compensation ratio for rem-based font sizes so they always
 * resolve to the design 16px root scale even if the browser overrides `html` font-size
 * (e.g., Chrome/Firefox default font size setting) or applies textZoom.
 */
export function computeRemTextCompensation(measuredTenRemPx: number): number {
  const expectedPx = REM_PROBE_UNITS * DESIGN_ROOT_PX;
  if (!Number.isFinite(measuredTenRemPx) || measuredTenRemPx <= 0) {
    return 1;
  }
  if (Math.abs(measuredTenRemPx - expectedPx) < TOLERANCE_PX) {
    return 1;
  }
  const raw = expectedPx / measuredTenRemPx;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(raw * 10000) / 10000));
}

function measureFontScales(): { pxScale: number; remScale: number } {
  if (typeof document === 'undefined' || !document.body) {
    return { pxScale: 1, remScale: 1 };
  }

  const createProbe = (fontSize: string): HTMLDivElement => {
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.textContent = 'أ';
    probe.style.position = 'fixed';
    probe.style.top = '-9999px';
    probe.style.left = '-9999px';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.margin = '0';
    probe.style.padding = '0';
    probe.style.border = '0';
    probe.style.lineHeight = '1';
    probe.style.fontSize = fontSize;
    probe.style.webkitTextSizeAdjust = '100%';
    (probe.style as CSSStyleDeclaration & { textSizeAdjust?: string }).textSizeAdjust = '100%';
    return probe;
  };

  const pxProbe = createProbe(`${PX_PROBE_BASE}px`);
  const remProbe = createProbe(`${REM_PROBE_UNITS}rem`);

  document.body.appendChild(pxProbe);
  document.body.appendChild(remProbe);

  const computedPx = Number.parseFloat(window.getComputedStyle(pxProbe).fontSize);
  const computedTenRemPx = Number.parseFloat(window.getComputedStyle(remProbe).fontSize);

  pxProbe.remove();
  remProbe.remove();

  return {
    pxScale: computeFontZoomCompensation(computedPx),
    remScale: computeRemTextCompensation(computedTenRemPx),
  };
}

/**
 * Locks the app's rendered text size against mobile OS font scaling / textZoom
 * and browser default font-size overrides without altering layout spacing or icons.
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
    const { pxScale, remScale } = measureFontScales();
    if (pxScale === 1 && remScale === 1) {
      root.removeAttribute('data-font-zoom-locked');
      root.style.removeProperty('--app-font-scale');
      root.style.removeProperty('--app-rem-text-scale');
    } else {
      root.style.setProperty('--app-font-scale', String(pxScale));
      root.style.setProperty('--app-rem-text-scale', String(remScale));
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
  window.addEventListener('pageshow', scheduleSync);
  window.addEventListener('load', scheduleSync);
  document.addEventListener('DOMContentLoaded', scheduleSync);
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(scheduleSync).catch(() => {
      // Ignore font readiness errors
    });
  }

  return () => {
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', scheduleSync);
    window.removeEventListener('orientationchange', scheduleSync);
    window.removeEventListener('pageshow', scheduleSync);
    window.removeEventListener('load', scheduleSync);
    document.removeEventListener('DOMContentLoaded', scheduleSync);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
