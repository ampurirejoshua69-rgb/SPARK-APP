import type { AppState, CountryCode, User, UserRole } from '../types';
import { isLikelyOffline } from './liteMode';
import { isNativeCapacitor } from './nativePlatform';

const AUTH_TOKEN_KEY = 'spark_auth_token';

function readStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

let authToken: string | null = readStoredAuthToken();
let adminToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) {
        window.localStorage.setItem(AUTH_TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(AUTH_TOKEN_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  if (token) {
    sparkRealtime.connect();
    sparkRealtime.authenticate(token);
  } else {
    sparkRealtime.disconnect();
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setAdminToken(token: string | null): void {
  adminToken = token;
}

export function getAdminToken(): string | null {
  return adminToken;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (adminToken) {
    headers['x-spark-admin-token'] = adminToken;
  }

  const method = String(options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 1;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 25_000)
        : null;
    try {
      const res = await fetch(url, {
        ...options,
        headers,
        signal: options.signal || controller.signal,
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const rawText = res.status === 204 ? '' : await res.text().catch(() => '');
      let data = {} as T & {
        error?: string;
        canClaimFirstRun?: boolean;
      };
      let jsonParseFailed = false;
      if (rawText.trim()) {
        try {
          data = JSON.parse(rawText) as T & {
            error?: string;
            canClaimFirstRun?: boolean;
          };
        } catch {
          jsonParseFailed = true;
        }
      }
      if (!res.ok) {
        const retryableStatus = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (retryableStatus && attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
          continue;
        }
        const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
          status?: number;
          canClaimFirstRun?: boolean;
        };
        err.status = res.status;
        err.canClaimFirstRun = data?.canClaimFirstRun;
        throw err;
      }
      if (
        res.status !== 204 &&
        (contentType.includes('text/html') ||
          jsonParseFailed ||
          (!data || typeof data !== 'object'))
      ) {
        const err = new Error('Unexpected non-JSON API response') as Error & {
          status?: number;
          noRetry?: boolean;
        };
        err.status = 502;
        err.noRetry = contentType.includes('text/html');
        throw err;
      }
      return data;
    } catch (err) {
      lastError = err;
      const errStatus = (err as { status?: number })?.status;
      const noRetry = (err as { noRetry?: boolean })?.noRetry;
      if (
        noRetry ||
        (typeof errStatus === 'number' && errStatus >= 400 && errStatus < 500 && errStatus !== 429)
      ) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
        continue;
      }
    } finally {
      if (timeoutId !== null && typeof window !== 'undefined') {
        window.clearTimeout(timeoutId);
      }
    }
  }

  if (lastError instanceof Error) {
    if (lastError.name === 'AbortError') {
      throw new Error('Request timed out on slow connection. Please try again.');
    }
    throw lastError;
  }
  throw new Error('Network request failed.');
}

export const api = {
  bootstrap: () =>
    requestJson<{ state: AppState; userToken?: string }>('/api/bootstrap'),
  signup: (payload: {
    name: string;
    phone: string;
    password: string;
    role: UserRole;
    country: CountryCode;
  }) =>
    requestJson<{ token: string; user: User; state: AppState }>(
      '/api/auth/signup',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  login: (payload: { phone: string; password: string; country?: CountryCode }) =>
    requestJson<{ token: string; user: User; state: AppState }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  supabaseSession: (
    accessToken: string,
    metadata?: {
      country?: CountryCode;
      role?: UserRole;
      name?: string;
      phone?: string;
      avatarUrl?: string;
    }
  ) =>
    requestJson<{ token: string; user: User; state: AppState }>(
      '/api/auth/supabase-session',
      {
        method: 'POST',
        body: JSON.stringify({ accessToken, ...metadata }),
      }
    ),
  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  adminStatus: () =>
    requestJson<{ isConfigured: boolean; canClaimFirstRun: boolean }>(
      '/api/admin/status'
    ),
  adminClaim: (email: string, password: string) =>
    requestJson<{ adminEmail: string; adminToken: string; state?: AppState }>(
      '/api/admin/claim',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    ),
  adminLogin: (email: string, password: string) =>
    requestJson<{ adminEmail: string; adminToken: string }>(
      '/api/admin/login',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    ),
  get: <T = Record<string, unknown>>(url: string) => requestJson<T>(url),
  post: <T = Record<string, unknown>>(url: string, body?: unknown) =>
    requestJson<T>(url, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T = Record<string, unknown>>(url: string, body?: unknown) =>
    requestJson<T>(url, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  del: <T = Record<string, unknown>>(url: string) =>
    requestJson<T>(url, { method: 'DELETE' }),
};

export type WsEventHandler = (event: string, payload: unknown) => void;

class SparkRealtimeManager {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsEventHandler>();
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private onlineBound = false;
  private shouldStayConnected = false;
  public myClientId: string | null = null;

  private handleBrowserOnline = () => {
    if (!this.shouldStayConnected) return;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connect();
  };

  subscribe(handler: WsEventHandler): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  on<T = unknown>(eventName: string, handler: (data: T) => void): () => void {
    const wrapped: WsEventHandler = (event, payload) => {
      if (event === eventName) {
        handler(payload as T);
      }
    };
    this.listeners.add(wrapped);
    return () => {
      this.listeners.delete(wrapped);
    };
  }

  connect(): void {
    if (typeof window === 'undefined') return;
    this.shouldStayConnected = true;
    if (!this.onlineBound) {
      window.addEventListener('online', this.handleBrowserOnline);
      this.onlineBound = true;
    }
    if (isLikelyOffline()) {
      return;
    }
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (
      isNativeCapacitor() &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      this.ws = null;
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      if (authToken) {
        this.authenticate(authToken);
      }
      this.emitLocal('ws:reconnected', {});
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as {
          event?: string;
          payload?: Record<string, unknown>;
        };
        if (!parsed?.event) return;
        if (parsed.event === 'auth:ok' && parsed.payload?.clientId) {
          this.myClientId = String(parsed.payload.clientId);
        }
        this.emitLocal(parsed.event, parsed.payload);
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.myClientId = null;
      if (this.shouldStayConnected && this.reconnectTimer === null) {
        this.reconnectAttempts += 1;
        const delayMs = Math.min(15_000, 2000 * Math.pow(2, Math.min(3, this.reconnectAttempts - 1)));
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          this.connect();
        }, delayMs);
      }
    };
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (typeof window !== 'undefined' && this.onlineBound) {
      window.removeEventListener('online', this.handleBrowserOnline);
      this.onlineBound = false;
    }
    this.ws?.close();
    this.ws = null;
    this.myClientId = null;
  }

  authenticate(token: string): void {
    this.send('auth', { token });
  }

  send(event: string, payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ event, payload }));
  }

  private emitLocal(event: string, payload: unknown): void {
    for (const listener of this.listeners) {
      listener(event, payload);
    }
  }
}

export const sparkRealtime = new SparkRealtimeManager();

export async function requestBrowserNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    if (Notification.permission === 'granted') return 'granted';
    return await Notification.requestPermission();
  } catch {
    return 'default';
  }
}

export function fireBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (Notification.permission !== 'granted') return;
    new Notification(title, {
      body,
      icon: '/assets/aistudio/Screenshot_20261127-224100__1___1__22686f34.png',
    });
  } catch {
    // Ignore browser notification errors cleanly
  }
}
