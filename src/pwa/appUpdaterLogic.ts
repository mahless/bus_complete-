/**
 * Pure decision helpers for automatic instant app updates.
 * Decoupled from browser globals so unit tests can verify every edge case directly.
 */

export const UNSAFE_RELOAD_PHASES = new Set(['playing', 'reviewing']);

/**
 * Returns true when `remoteVersion` represents a newly deployed production build
 * distinct from the currently running `currentVersion`.
 */
export function isNewerBuildVersion(
  currentVersion: string | null | undefined,
  remoteVersion: string | null | undefined,
): boolean {
  const current = typeof currentVersion === 'string' ? currentVersion.trim() : '';
  const remote = typeof remoteVersion === 'string' ? remoteVersion.trim() : '';
  if (!current || !remote) return false;
  if (current === 'dev' || remote === 'dev') return false;
  return current !== remote;
}

/**
 * Returns true when reloading the app will not interrupt active typing or answer review.
 */
export function canAutoReloadSafely(roomPhase: string | null | undefined): boolean {
  if (!roomPhase) return true;
  return !UNSAFE_RELOAD_PHASES.has(roomPhase);
}

/**
 * Prevents infinite reload loops if a proxy/CDN temporarily returns an outdated bundle
 * for a version we already attempted to reload into.
 */
export function shouldTriggerReloadForVersion(
  remoteVersion: string,
  lastReloadedVersion: string | null | undefined,
): boolean {
  const remote = remoteVersion.trim();
  if (!remote || remote === 'dev') return false;
  return (lastReloadedVersion ?? '').trim() !== remote;
}
