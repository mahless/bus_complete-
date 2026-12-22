export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; needsRefresh?: boolean };

const RETRYABLE_STATUSES = new Set([502, 503, 504]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export async function apiJson<T>(
  url: string,
  init: RequestInit = {},
  maxRetries = 2,
  timeoutMs = 8000,
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal ?? controller?.signal,
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (timeoutId) clearTimeout(timeoutId);

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const redirectedCrossOrigin =
        res.redirected &&
        typeof window !== 'undefined' &&
        !res.url.startsWith(window.location.origin);

      // Retry transient Cloud Run cold-start / gateway responses
      if (RETRYABLE_STATUSES.has(res.status) && attempt < maxRetries) {
        await delay(900 * (attempt + 1));
        continue;
      }

      // Handle auth-proxy redirects or non-JSON HTML responses cleanly
      if (redirectedCrossOrigin || !contentType.includes('application/json')) {
        if (attempt < maxRetries && res.status >= 500) {
          await delay(900 * (attempt + 1));
          continue;
        }
        return {
          ok: false,
          status: res.status,
          error:
            'انتهت جلسة الاتصال بالخادم داخل التطبيق، اضغط «تحديث التطبيق» لإعادة تنشيط الاتصال.',
          needsRefresh: true,
        };
      }

      const data = (await res.json()) as T & { error?: string };
      if (!res.ok) {
        if (typeof data?.error !== 'string' || !data.error) {
          console.error('[apiJson] Unexpected error payload:', {
            method: init.method ?? 'GET',
            url,
            status: res.status,
            contentType,
            bodyKeys: data && typeof data === 'object' ? Object.keys(data) : [],
          });
        }
        const fallbackError =
          res.status === 401
            ? 'انتهت جلسة الدخول أو تعذر التحقق منها، أعد تسجيل الدخول ثم حاول مجددًا.'
            : res.status === 403
              ? 'لا تملك صلاحية تنفيذ هذا الطلب حاليًا.'
              : res.status === 404
                ? 'تعذر العثور على الخدمة المطلوبة على الخادم.'
                : `حدث خطأ من الخادم (${res.status})، حاول مجددًا.`;
        return {
          ok: false,
          status: res.status,
          error: typeof data?.error === 'string' && data.error ? data.error : fallbackError,
        };
      }

      return { ok: true, status: res.status, data };
    } catch {
      if (timeoutId) clearTimeout(timeoutId);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          status: 0,
          error: 'أنت غير متصل بالإنترنت حاليًا، تحقق من الشبكة ثم حاول مجددًا.',
        };
      }

      if (attempt < maxRetries) {
        await delay(900 * (attempt + 1));
        continue;
      }

      if (isStandalonePWA()) {
        return {
          ok: false,
          status: 0,
          error:
            'تعذر الوصول إلى الخادم من التطبيق المثبّت. اضغط «تحديث التطبيق» لإعادة تنشيط الجلسة والاتصال.',
          needsRefresh: true,
        };
      }

      return {
        ok: false,
        status: 0,
        error: 'تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت أو أعد المحاولة.',
        needsRefresh: true,
      };
    }
  }

  return {
    ok: false,
    status: 0,
    error: 'تعذر الاتصال بالخادم، حاول مجددًا.',
    needsRefresh: true,
  };
}

export function warmUpServer(): void {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  void fetch('/api/health', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  }).catch(() => {
    // Silent warm-up only
  });
}
