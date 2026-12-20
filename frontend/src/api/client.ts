import axios, { type InternalAxiosRequestConfig } from 'axios';

const RAW_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

// The local address is for development only and is left out of production builds
const DEFAULT_BASE_URL = import.meta.env.DEV ? 'http://127.0.0.1:8001/api/v1' : '/api/v1';

export const API_BASE_URL = (RAW_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');

/** Origin used to resolve relative backend URLs such as /api/v1/voice/audio/{id}.mp3 */
export const API_ORIGIN = (() => {
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return '';
  }
})();

export function resolveBackendAssetUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (!API_ORIGIN) return url;
  return `${API_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}`;
}

export const SESSION_STORAGE_KEYS = {
  token: 'nr_rider_access_token',
  riderId: 'nr_rider_id',
} as const;

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEYS.token);
  } catch {
    return null;
  }
}

export function setStoredSession(riderId: string, token: string): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEYS.riderId, riderId);
    localStorage.setItem(SESSION_STORAGE_KEYS.token, token);
  } catch {
    // ignore storage errors
  }
}

export function setStoredRiderId(riderId: string): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEYS.riderId, riderId);
  } catch {
    // ignore storage errors
  }
}

export function getStoredRiderId(): string | null {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEYS.riderId);
  } catch {
    return null;
  }
}

export function clearStoredSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEYS.token);
    localStorage.removeItem(SESSION_STORAGE_KEYS.riderId);
  } catch {
    // ignore storage errors
  }
}

let onUnauthorizedCallback: (() => void) | null = null;

export function registerUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  // Never attach bearer token to unrelated third-party origins.
  const targetUrl = config.url ?? '';
  const isAbsoluteOtherOrigin =
    /^https?:\/\//i.test(targetUrl) && !targetUrl.startsWith(API_BASE_URL) && !targetUrl.startsWith(API_ORIGIN);

  if (!isAbsoluteOtherOrigin) {
    const token = getStoredToken();
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const reqUrl = error.config?.url ?? '';
      const sentAuth = Boolean(error.config?.headers?.Authorization);
      if (sentAuth && !/\/riders\/log(in|out)$/.test(reqUrl)) {
        onUnauthorizedCallback?.();
      }
    }
    return Promise.reject(error);
  },
);
