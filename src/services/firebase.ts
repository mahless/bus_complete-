import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function createResilientFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    // Fallback if already initialized in the current runtime
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

// Pass explicit firestoreDatabaseId from provisioned config
export const db = createResilientFirestore();
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure auth session persists cleanly across PWA restarts
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence errors in restricted environments
});

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/internal-error',
  'auth/web-storage-unsupported',
]);

function isInsideIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function getFirebaseAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '');
  }
  return '';
}

export function isAuthCancellationError(error: unknown): boolean {
  const code = getFirebaseAuthErrorCode(error);
  return code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
}

export function formatFirebaseAuthError(error: unknown): string {
  const code = getFirebaseAuthErrorCode(error);
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return host
        ? `هذا النطاق (${host}) غير مضاف في النطاقات المصرّح بها في Firebase Auth. أضفه من لوحة Firebase أو افتح التطبيق من الرابط الرسمي.`
        : 'هذا النطاق غير مصرّح له بتسجيل الدخول عبر Google في إعدادات Firebase.';
    case 'auth/popup-blocked':
      return 'تم حظر نافذة تسجيل الدخول من المتصفح. اسمح بالنوافذ المنبثقة أو افتح التطبيق في متصفح Chrome/Safari مباشرة ثم حاول مجددًا.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بخدمة تسجيل الدخول من Google، تحقق من الإنترنت أو جرّب تعطيل الـ VPN ثم أعد المحاولة.';
    case 'auth/operation-not-allowed':
      return 'تسجيل الدخول عبر Google غير مفعّل في مشروع Firebase حاليًا.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'المتصفح الحالي داخل التطبيق لا يدعم نافذة تسجيل الدخول المنبثقة؛ افتح الرابط في Chrome أو Safari ثم سجّل الدخول.';
    case 'auth/web-storage-unsupported':
      return 'الكوكيز أو التخزين المحلي معطّل في المتصفح؛ فعّل الكوكيز لإتمام تسجيل الدخول عبر Google.';
    default:
      return code
        ? `تعذر تسجيل الدخول عبر Google (${code})، حاول مجددًا.`
        : 'تعذر تسجيل الدخول عبر Google، حاول مجددًا.';
  }
}

export type GoogleSignInOutcome =
  | { redirected: false; credential: UserCredential }
  | { redirected: true };

/**
 * Prefers `signInWithPopup` (works in AI Studio iframe & desktop/mobile tabs) and
 * automatically falls back to `signInWithRedirect` when running top-level (e.g. installed PWA)
 * if the browser blocks or rejects popups.
 */
export async function signInWithGoogle(
  onBeforeRedirect?: () => void,
): Promise<GoogleSignInOutcome> {
  try {
    const credential = await signInWithPopup(auth, googleAuthProvider);
    return { redirected: false, credential };
  } catch (error: unknown) {
    const code = getFirebaseAuthErrorCode(error);
    if (POPUP_FALLBACK_CODES.has(code) && !isInsideIframe()) {
      onBeforeRedirect?.();
      await signInWithRedirect(auth, googleAuthProvider);
      return { redirected: true };
    }
    throw error;
  }
}

export const completeGoogleRedirectSignIn = () => getRedirectResult(auth);
export const signOutFromGoogle = () => signOut(auth);
export const signInAsGuest = () => signInAnonymously(auth);

export function isAnonymousAuthDisabledError(error: unknown): boolean {
  const code = getFirebaseAuthErrorCode(error);
  return (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/admin-restricted-operation' ||
    code === 'auth/restricted-operation'
  );
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const user: User | null = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function hasValidFirebaseConfig(): boolean {
  const { projectId, apiKey, appId, firestoreDatabaseId } = firebaseConfig;
  if (!projectId || !apiKey || !appId || !firestoreDatabaseId) {
    return false;
  }
  return projectId !== 'remixed-project-id';
}

function isOfflineOrUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '').toLowerCase() : '';
  const msg = 'message' in error ? String((error as { message?: unknown }).message ?? '').toLowerCase() : '';
  return code === 'unavailable' || msg.includes('the client is offline') || msg.includes('offline');
}

let connectionCheckStarted = false;

async function testConnection(retried = false): Promise<void> {
  if (!hasValidFirebaseConfig()) {
    console.error('Please check your Firebase configuration.');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => void testConnection(false), { once: true });
    }
    return;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') {
          void testConnection(false);
        }
      },
      { once: true },
    );
    return;
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code ?? '').toLowerCase()
        : '';
    // A permission-denied response proves Cloud Firestore is reachable and security rules are active.
    if (code === 'permission-denied') {
      return;
    }
    if (isOfflineOrUnavailableError(error)) {
      if (!retried && typeof window !== 'undefined') {
        window.setTimeout(() => void testConnection(true), 2500);
        return;
      }
      console.warn(
        'Firestore is temporarily unreachable from this network; the client will reconnect automatically when connectivity improves.',
      );
    }
  }
}

function scheduleConnectionCheck(): void {
  if (connectionCheckStarted) return;
  connectionCheckStarted = true;
  if (typeof window === 'undefined') {
    void testConnection();
    return;
  }
  const run = () => {
    window.setTimeout(() => void testConnection(), 250);
  };
  if (document.readyState === 'complete') {
    run();
  } else {
    window.addEventListener('load', run, { once: true });
  }
}

scheduleConnectionCheck();
