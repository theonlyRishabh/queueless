export const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
export const API_BASE = `${API_ORIGIN}/api/v1`;
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export const TOKEN_KEY = 'ql_token';
export const ORG_KEY = 'ql_org';
export const TICKETS_KEY = 'ql_tickets';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export function getStoredOrgId(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(ORG_KEY);
}

export function setStoredOrgId(orgId: string | null): void {
  if (typeof window === 'undefined') return;
  if (orgId) window.localStorage.setItem(ORG_KEY, orgId);
  else window.localStorage.removeItem(ORG_KEY);
}

let refreshInFlight: Promise<string | null> | null = null;

async function tryRefresh(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { accessToken?: string };
        if (data.accessToken) {
          setStoredToken(data.accessToken);
          return data.accessToken;
        }
        return null;
      } catch {
        return null;
      } finally {
        setTimeout(() => {
          refreshInFlight = null;
        }, 0);
      }
    })();
  }
  return refreshInFlight;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  org?: boolean | string;
  retry?: boolean;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, org = true, retry = true, signal } = options;
  const send = async (token: string | null): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    const orgId = typeof org === 'string' ? org : org ? getStoredOrgId() : null;
    if (orgId) headers['X-Organization-Id'] = orgId;
    return fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      cache: 'no-store',
    });
  };

  let token = getStoredToken();
  let res: Response;
  try {
    res = await send(token);
  } catch {
    throw new ApiError('Cannot reach the QueueLess server. Check your connection and try again.', 0, 'NETWORK_ERROR');
  }

  if (res.status === 401 && auth && retry) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      res = await send(refreshed);
    } else if (token) {
      setStoredToken(null);
    }
  }

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') ?? '';
  const payload: unknown = contentType.includes('application/json') ? await res.json().catch(() => null) : await res.text().catch(() => '');

  if (!res.ok) {
    const err = (payload && typeof payload === 'object' ? payload : {}) as {
      code?: string;
      message?: string;
      details?: unknown;
    };
    throw new ApiError(err.message ?? `Request failed (${res.status})`, res.status, err.code ?? 'REQUEST_FAILED', err.details);
  }

  return payload as T;
}

export async function apiDownload(path: string, filename: string): Promise<void> {
  const token = getStoredToken();
  const orgId = getStoredOrgId();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(orgId ? { 'X-Organization-Id': orgId } : {}),
    },
    credentials: 'include',
  });
  if (!res.ok) throw new ApiError('Export failed. Please try again.', res.status, 'EXPORT_FAILED');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

export function fieldErrors(err: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (err instanceof ApiError && err.details && typeof err.details === 'object') {
    const issues = (err.details as { issues?: Array<{ path?: string; message?: string }> }).issues;
    if (Array.isArray(issues)) {
      for (const issue of issues) {
        if (issue.path && issue.message && !out[issue.path]) out[issue.path] = issue.message;
      }
    }
  }
  return out;
}
