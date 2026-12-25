const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

let accessTokenMemory: string | null = null;

export function setAccessToken(token: string | null) {
  accessTokenMemory = token;
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export interface ApiError {
  status: number;
  error: string;
  message: string;
  messageHi?: string;
  waitSeconds?: number;
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)janseva_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function tryRefresh(): Promise<string | null> {
  const csrf = readCsrfCookie();
  if (!csrf) return null;
  const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF-Token': csrf },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { accessToken?: string };
  if (data.accessToken) {
    accessTokenMemory = data.accessToken;
    return data.accessToken;
  }
  return null;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  const method = (options.method ?? 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = readCsrfCookie();
    if (csrf && !headers.has('X-CSRF-Token')) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOn401 && !path.includes('/auth/login')) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      return apiFetch<T>(path, options, false);
    }
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: ApiError = {
      status: res.status,
      error: payload.error ?? 'NETWORK_ERROR',
      message: payload.message ?? 'Unable to reach server. Your draft is safely stored locally.',
      messageHi: payload.messageHi,
      waitSeconds: payload.waitSeconds,
    };
    throw err;
  }

  return payload as T;
}
