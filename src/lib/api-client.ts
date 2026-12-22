import { AGREEMENTS_REQUIRED_EVENT } from '@/features/auth/agreement-events';
import { useAuthStore } from '@/features/auth/stores/authStore';
import type { AuthSession } from '@/features/auth/types/auth-session.ts';
import type { ApiError, ApiResponse } from '@/shared/types/api-types.ts';
import {
  createApiError,
  DEFAULT_NETWORK_ERROR_MESSAGE,
  normalizeApiError,
} from '@/shared/api/api-errors.ts';
import { ApiErrorCode } from '@/shared/api/heartlog.generated.ts';
import { getAuthGeneration } from '@/features/auth/authSessionCoordinator.ts';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
export const AUTH_UNAUTHORIZED_EVENT = 'auth:unauthorized';
export const AUTH_LOGOUT_EVENT = 'auth:logout';
const ACCESS_TOKEN_REFRESH_BUFFER_MS = 60_000;
const REQUEST_TIMEOUT_MS = 60_000;

type RequestBehavior = {
  preserveAuthOnUnauthorized?: boolean;
};

function handleUnauthorizedResponse() {
  const authStore = useAuthStore.getState();

  if (!authStore.session) {
    return;
  }

  authStore.clearAuth();

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_UNAUTHORIZED_EVENT));
  }
}

function shouldSkipAuthRefresh(endpoint: string) {
  return (
    endpoint === '/api/auth/login' ||
    endpoint === '/api/auth/register' ||
    endpoint === '/api/auth/forgot-password' ||
    endpoint === '/api/auth/reset-password' ||
    endpoint === '/api/auth/refresh' ||
    endpoint === '/api/auth/logout'
  );
}

function shouldIncludeCredentials(endpoint: string) {
  return (
    endpoint === '/api/auth/login' ||
    endpoint === '/api/auth/register' ||
    endpoint === '/api/auth/forgot-password' ||
    endpoint === '/api/auth/reset-password' ||
    endpoint === '/api/auth/refresh' ||
    endpoint === '/api/auth/logout' ||
    endpoint === '/api/auth/me'
  );
}

function isSessionExpiring(session: AuthSession) {
  const expiresAtMs = Date.parse(session.expiresAt);

  if (Number.isNaN(expiresAtMs)) {
    return true;
  }

  return expiresAtMs - Date.now() <= ACCESS_TOKEN_REFRESH_BUFFER_MS;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const responseText = await response.text().catch(() => '');

  try {
    const errorBody = responseText ? JSON.parse(responseText) : null;

    return normalizeApiError(errorBody, {
      status: response.status,
      fallbackMessage: responseText || undefined,
    });
  } catch {
    return normalizeApiError(responseText || null, {
      status: response.status,
      fallbackMessage: responseText || undefined,
    });
  }
}

export class ApiClient {
  private baseURL: string;
  private refreshPromise: Promise<AuthSession> | null = null;

  constructor(baseURL: string = API_URL) {
    this.baseURL = baseURL;
  }

  private async refreshSession(): Promise<AuthSession> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    if (!useAuthStore.getState().session) {
      handleUnauthorizedResponse();
      throw createApiError({
        message: 'Missing auth session.',
        code: ApiErrorCode.unauthorized,
        status: 401,
        kind: 'unexpected',
      });
    }

    const requestGeneration = getAuthGeneration();
    this.refreshPromise = (async () => {
      let response: Response;

      try {
        response = await fetch(`${this.baseURL}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
      } catch {
        throw createApiError({
          message: DEFAULT_NETWORK_ERROR_MESSAGE,
          kind: 'network',
        });
      }

      if (!response.ok) {
        const error = await parseErrorResponse(response);

        if (response.status === 401 || response.status === 403) {
          handleUnauthorizedResponse();
        }

        throw error;
      }

      const refreshResponse = (await response.json()) as ApiResponse<AuthSession>;

      if (!refreshResponse.success || !refreshResponse.data) {
        throw createApiError({
          message: refreshResponse.message || 'Session refresh failed.',
          kind: 'unexpected',
        });
      }

      if (requestGeneration !== getAuthGeneration()) {
        throw createApiError({
          message: 'Authentication changed while refreshing.',
          kind: 'unexpected',
          status: 401,
          code: ApiErrorCode.unauthorized,
        });
      }
      useAuthStore.getState().setSession(refreshResponse.data);
      return refreshResponse.data;
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  private async ensureValidAccessToken(endpoint: string): Promise<string | null> {
    if (shouldSkipAuthRefresh(endpoint)) {
      return null;
    }

    const session = useAuthStore.getState().session;

    if (!session) {
      return null;
    }

    if (!isSessionExpiring(session)) {
      return session.accessToken;
    }

    const refreshedSession = await this.refreshSession();
    return refreshedSession.accessToken;
  }

  private async sendRequest(endpoint: string, options: RequestInit = {}): Promise<Response> {
    const token = await this.ensureValidAccessToken(endpoint);
    return this.fetchWithToken(endpoint, options, token);
  }

  private async fetchWithToken(
    endpoint: string,
    options: RequestInit = {},
    token: string | null,
  ): Promise<Response> {
    const headers: Record<string, string> = {};

    if (options.body) {
      headers['Content-Type'] = 'application/json';
    }

    if (options.headers) {
      Object.assign(headers, options.headers);
    }

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let response;
    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeoutController.signal])
      : timeoutController.signal;
    const requestOptions: RequestInit = {
      ...options,
      headers,
      credentials: shouldIncludeCredentials(endpoint) ? 'include' : options.credentials,
    };

    // Vitest's jsdom AbortController is not compatible with Node's fetch
    // adapter. Production requests retain the timeout and cancellation signal.
    if (import.meta.env.MODE !== 'test') {
      requestOptions.signal = signal;
    } else {
      delete requestOptions.signal;
    }

    try {
      response = await fetch(`${this.baseURL}${endpoint}`, requestOptions);
    } catch (error) {
      // Preserve caller cancellations; only the internal timeout is translated.
      if (options.signal?.aborted) {
        throw error;
      }

      if (timeoutController.signal.aborted) {
        throw createApiError({
          message: 'The request took too long to complete. Please try again.',
          kind: 'network',
          raw: error,
        });
      }
      // Network error (backend unreachable)
      throw createApiError({
        message: DEFAULT_NETWORK_ERROR_MESSAGE,
        kind: 'network',
        raw: error,
      });
    } finally {
      clearTimeout(timeout);
    }

    return response;
  }

  async request<T>(
    endpoint: string,
    options: RequestInit = {},
    behavior: RequestBehavior = {},
  ): Promise<T> {
    let response = await this.sendRequest(endpoint, options);

    if (
      response.status === 401 &&
      !shouldSkipAuthRefresh(endpoint) &&
      useAuthStore.getState().session &&
      !behavior.preserveAuthOnUnauthorized
    ) {
      const refreshedSession = await this.refreshSession();
      response = await this.fetchWithToken(endpoint, options, refreshedSession.accessToken);
    }

    if (!response.ok) {
      if (response.status === 401 && !behavior.preserveAuthOnUnauthorized) {
        handleUnauthorizedResponse();
      }

      const error = await parseErrorResponse(response);
      if (
        error.code === 'agreements_required' ||
        (error.code === 'legal_content_outdated' && !endpoint.includes('/journal-consent'))
      ) {
        window.dispatchEvent(new Event(AGREEMENTS_REQUIRED_EVENT));
      }
      throw error;
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return response.json();
  }

  async getWithAccessToken<T>(endpoint: string, accessToken: string): Promise<T> {
    const response = await this.fetchWithToken(endpoint, { method: 'GET' }, accessToken);

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    return response.json();
  }

  async get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  async post<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async put<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();
