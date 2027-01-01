import { supabase } from '../lib/supabase';
import { buildAuthHeaders } from './authHeaders';
import { API_URL } from '../config/api';

const DEFAULT_TIMEOUT_MS = 90_000;
const CSRF_TIMEOUT_MS = 5_000;
let csrfTokenCache = null;
let csrfTokenPromise = null;

function readCsrfCookie() {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)__csrf_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function getCsrfToken(timeoutMs) {
  const cookieToken = readCsrfCookie();
  if (cookieToken) {
    csrfTokenCache = cookieToken;
    return cookieToken;
  }
  if (csrfTokenCache) return csrfTokenCache;

  if (!csrfTokenPromise) {
    csrfTokenPromise = fetchWithTimeout(
      '/api/csrf-token',
      { credentials: 'include' },
      Math.min(CSRF_TIMEOUT_MS, timeoutMs || CSRF_TIMEOUT_MS),
    )
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        csrfTokenCache = data?.csrfToken || null;
        return csrfTokenCache;
      })
      .catch(() => null)
      .finally(() => {
        csrfTokenPromise = null;
      });
  }

  return csrfTokenPromise;
}

async function fetchWithTimeout(url, init, timeoutMs) {
  // Callers that manage their own AbortController keep full control.
  if (!timeoutMs || init?.signal) return fetch(url, init);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch wrapper with automatic Supabase token refresh on 401.
 *
 * The axios interceptor in AuthContext handles token refresh for axios calls,
 * but many components (DSACodeEditor, CodingPlayground, TestCasePanel) use
 * raw fetch(). This utility provides the same silent-refresh behaviour for
 * fetch()-based API calls.
 *
 * Usage:  const res = await authFetch(url, { method: 'POST', body: ... });
 *         — headers (Content-Type + Authorization) are injected automatically.
 *         — on 401 the Supabase session is refreshed and the request retried once.
 *         — requests time out after 90s by default; pass `timeoutMs` to override
 *           (or `0` to disable, or your own `signal` to manage it yourself).
 */
export async function authFetch(url, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    ...fetchOptions
  } = options;
  const method = String(fetchOptions.method || 'GET').toUpperCase();
  let csrfToken = null;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    csrfToken = await getCsrfToken(timeoutMs);
  }
  // Merge caller-provided headers on top of the default auth headers.
  const headers = {
    ...buildAuthHeaders(),
    ...(fetchOptions.headers || {}),
  };
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  if (typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData) {
    delete headers['Content-Type'];
    delete headers['content-type'];
  }

  const response = await fetchWithTimeout(
    url,
    { ...fetchOptions, credentials: 'include', headers },
    timeoutMs,
  );

  // If not a 401, return as-is (including 403 — that means genuine permission denial).
  if (response.status !== 401) {
    return response;
  }

  // Attempt silent token refresh.
  try {
    if (supabase) {
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data?.session?.access_token) {
        // Keep the access token for legacy header-based callers. The refresh token
        // remains in the HttpOnly cookie issued by the backend.
        const newToken = data.session.access_token;
        localStorage.setItem('token', newToken);

        // Retry the original request with the fresh token.
        const retryHeaders = {
          ...headers,
          Authorization: `Bearer ${newToken}`,
        };

        return fetchWithTimeout(
          url,
          { ...fetchOptions, credentials: 'include', headers: retryHeaders },
          timeoutMs,
        );
      }
    }

    // Fallback silent refresh via /api/auth/refresh for custom JWT backend
    const refreshToken = localStorage.getItem('refreshToken');
    const refreshHeaders = {
      'Content-Type': 'application/json',
    };
    if (csrfToken) refreshHeaders['X-CSRF-Token'] = csrfToken;

    const refreshRes = await fetchWithTimeout(
      `${API_URL}/api/auth/refresh`,
      {
        method: 'POST',
        credentials: 'include',
        headers: refreshHeaders,
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      },
      Math.min(CSRF_TIMEOUT_MS, timeoutMs || CSRF_TIMEOUT_MS),
    );

    if (refreshRes.ok) {
      const refreshData = await refreshRes.json();
      const newToken = refreshData?.token;
      if (newToken) {
        localStorage.setItem('token', newToken);
        const retryHeaders = {
          ...headers,
          Authorization: `Bearer ${newToken}`,
        };
        return fetchWithTimeout(
          url,
          { ...fetchOptions, credentials: 'include', headers: retryHeaders },
          timeoutMs,
        );
      }
    }

    return response;
  } catch {
    // Refresh threw — return the original 401 response.
    return response;
  }
}
