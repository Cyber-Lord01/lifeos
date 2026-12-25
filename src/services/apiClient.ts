import {
  getApiBaseUrl,
  getApiBaseUrlCandidates,
  isEphemeralTunnelUrl,
  isNativeReleaseMode,
  validateReleaseApiUrl,
  DEFAULT_REQUEST_TIMEOUT_MS,
  API_ENDPOINTS,
} from '../constants/api';
import {
  getAccessToken,
  getRefreshToken,
  saveTokens,
  clearTokens,
} from './tokenStorage';

/**
 * Standard HTTP methods supported by the API client
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Options for configuring individual API requests
 */
export interface RequestOptions {
  /** Optional custom headers */
  headers?: Record<string, string>;
  /** Optional URL query parameters (strictly non-sensitive) */
  params?: Record<string, string | number | boolean | undefined | null>;
  /** Request body (objects will be automatically JSON-serialized) */
  body?: any;
  /** Request timeout in milliseconds (defaults to DEFAULT_REQUEST_TIMEOUT_MS) */
  timeoutMs?: number;
  /** Optional Bearer token for authorization header (never passed in query params) */
  token?: string;
  /** Optional external AbortSignal */
  signal?: AbortSignal;
  /** Internal retry flag to prevent infinite refresh retry loops */
  _retry?: boolean;
  /** Explicitly bypass automatic 401 token refresh interceptor */
  skipAuthRefresh?: boolean;
}

/**
 * Detailed validation error item structure (matching FastAPI / Pydantic 422 schemas)
 */
export interface ApiValidationErrorItem {
  loc?: (string | number)[];
  msg?: string;
  type?: string;
  [key: string]: any;
}

/**
 * Unified API Error class providing typed access to HTTP status, error payloads,
 * and network/timeout condition flags.
 */
export class ApiError extends Error {
  public readonly status: number;
  public readonly statusText: string;
  public readonly data: any;
  public readonly isNetworkError: boolean;
  public readonly isTimeout: boolean;

  constructor(options: {
    message: string;
    status?: number;
    statusText?: string;
    data?: any;
    isNetworkError?: boolean;
    isTimeout?: boolean;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.statusText = options.statusText ?? '';
    this.data = options.data ?? null;
    this.isNetworkError = options.isNetworkError ?? false;
    this.isTimeout = options.isTimeout ?? false;

    // Maintain proper prototype chain for ES5 / CommonJS targets
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

/**
 * Centralized, typed HTTP client for LifeOS API communication.
 * Includes automatic 401 token refresh interceptor with single-flight deduplication.
 */
export class ApiClient {
  private customBaseUrl: string | null = null;
  /** Working candidate base URL discovered via automatic runtime failover */
  private resolvedBaseUrl: string | null = null;
  /** Candidate signature used to invalidate cached failover when env/host changes */
  private lastCandidatesKey: string | null = null;
  /** In-flight single-flight refresh promise shared across concurrent 401 requests */
  private refreshPromise: Promise<string | null> | null = null;

  private authExpiredListeners: Array<() => void> = [];
  private tokenRefreshedListeners: Array<(newToken: string) => void> = [];

  /**
   * Override base URL (useful for testing or dynamic environment switching)
   */
  public setBaseUrl(url: string | null): void {
    if (url !== null && isNativeReleaseMode()) {
      this.customBaseUrl = validateReleaseApiUrl(url);
    } else {
      this.customBaseUrl = url ? url.replace(/\/+$/, '') : null;
    }
    this.resolvedBaseUrl = null;
    this.lastCandidatesKey = null;
  }

  /**
   * Clears any cached failover base URL so the next request re-evaluates candidates in priority order.
   */
  public resetResolvedBaseUrl(): void {
    this.resolvedBaseUrl = null;
    this.lastCandidatesKey = null;
  }

  private isAbsoluteUrlEndpoint(endpoint: string): boolean {
    return /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(endpoint.trim());
  }

  private getOrderedCandidateBaseUrls(): string[] {
    const nativeRelease = isNativeReleaseMode();
    if (this.customBaseUrl) {
      if (nativeRelease) {
        return [validateReleaseApiUrl(this.customBaseUrl)];
      }
      return [this.customBaseUrl];
    }

    const candidates = getApiBaseUrlCandidates();
    const key = candidates.join('|');
    if (this.lastCandidatesKey !== key) {
      this.resolvedBaseUrl = null;
      this.lastCandidatesKey = key;
    }

    if (this.resolvedBaseUrl && candidates.includes(this.resolvedBaseUrl)) {
      if (nativeRelease) {
        const validatedCachedUrl = validateReleaseApiUrl(this.resolvedBaseUrl);
        return [
          validatedCachedUrl,
          ...candidates.filter((candidate) => candidate !== validatedCachedUrl),
        ];
      }
      return [
        this.resolvedBaseUrl,
        ...candidates.filter((candidate) => candidate !== this.resolvedBaseUrl),
      ];
    }

    return candidates;
  }

  /**
   * Resolves the current base URL, prioritizing any explicit override
   * before falling back to the centralized `getApiBaseUrl()`.
   */
  public getBaseUrl(): string {
    if (this.customBaseUrl) {
      return this.customBaseUrl;
    }
    const candidates = this.getOrderedCandidateBaseUrls();
    return candidates[0] || getApiBaseUrl();
  }

  /**
   * Register a callback invoked when authentication has expired and cannot be refreshed.
   */
  public onAuthExpired(listener: () => void): () => void {
    this.authExpiredListeners.push(listener);
    return () => {
      this.authExpiredListeners = this.authExpiredListeners.filter(
        (l) => l !== listener
      );
    };
  }

  /**
   * Register a callback invoked when a token pair has been successfully rotated.
   */
  public onTokenRefreshed(listener: (newToken: string) => void): () => void {
    this.tokenRefreshedListeners.push(listener);
    return () => {
      this.tokenRefreshedListeners = this.tokenRefreshedListeners.filter(
        (l) => l !== listener
      );
    };
  }

  private notifyAuthExpired(): void {
    for (const listener of this.authExpiredListeners) {
      try {
        listener();
      } catch {
        // Listener exception must not break interceptor flow
      }
    }
  }

  private notifyTokenRefreshed(newToken: string): void {
    for (const listener of this.tokenRefreshedListeners) {
      try {
        listener(newToken);
      } catch {
        // Listener exception must not break interceptor flow
      }
    }
  }

  /**
   * Determines whether an endpoint is an authentication lifecycle endpoint
   * that must never trigger recursive token refresh on 401.
   */
  private isAuthLifecycleEndpoint(endpoint: string): boolean {
    return (
      endpoint === API_ENDPOINTS.AUTH_LOGIN ||
      endpoint === API_ENDPOINTS.AUTH_REGISTER ||
      endpoint === API_ENDPOINTS.AUTH_REFRESH ||
      endpoint === API_ENDPOINTS.AUTH_LOGOUT ||
      endpoint.endsWith('/api/v1/auth/login') ||
      endpoint.endsWith('/api/v1/auth/register') ||
      endpoint.endsWith('/api/v1/auth/refresh') ||
      endpoint.endsWith('/api/v1/auth/logout')
    );
  }

  /**
   * Single-flight token refresh coordinator.
   * Ensures multiple concurrent 401 requests coalesce into a single backend refresh call,
   * protecting against race conditions and token reuse rejection.
   *
   * @param failedToken - Optional access token that encountered 401. If storage already
   * contains a newer access token (due to an earlier completed refresh), this method
   * immediately returns the latest token from storage without performing a duplicate refresh.
   */
  public async refreshTokensSingleFlight(
    failedToken?: string | null
  ): Promise<string | null> {
    // 1. Concurrency guard: If a refresh operation is ALREADY in-flight, join it synchronously on entry.
    // Crucial: Checking this before any async operations prevents a concurrent request from initiating
    // an interleaved storage read while an active refresh is underway.
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    // 2. Persistent storage stale check: Check if SecureStore contains a newer token from an already completed refresh.
    if (failedToken) {
      try {
        const latestStoredToken = await getAccessToken();
        if (latestStoredToken && latestStoredToken !== failedToken) {
          return latestStoredToken;
        }
      } catch {
        // Fall through to normal refresh flow if storage read encounters error
      }
    }

    // 3. Re-check in case another request initiated a refresh while awaiting getAccessToken()
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        const storedRefreshToken = await getRefreshToken();
        if (!storedRefreshToken) {
          // Missing refresh token: safely clear credentials
          await clearTokens();
          this.notifyAuthExpired();
          return null;
        }

        // Call the refresh endpoint directly with skipAuthRefresh and _retry to prevent recursion
        let tokens: {
          access_token: string;
          refresh_token: string;
          token_type: string;
        } | null = null;

        try {
          tokens = await this.request<{
            access_token: string;
            refresh_token: string;
            token_type: string;
          }>(API_ENDPOINTS.AUTH_REFRESH, {
            method: 'POST',
            body: { refresh_token: storedRefreshToken },
            skipAuthRefresh: true,
            _retry: true,
          });
        } catch (refreshErr: any) {
          // Backend rejected refresh token (400 or 401 = invalid/expired/revoked/reused)
          if (
            refreshErr instanceof ApiError &&
            (refreshErr.status === 401 || refreshErr.status === 400)
          ) {
            await clearTokens();
            this.notifyAuthExpired();
          }
          return null;
        }

        if (!tokens?.access_token || !tokens?.refresh_token) {
          await clearTokens();
          this.notifyAuthExpired();
          return null;
        }

        // Save newly issued token pair using secure token storage
        const saved = await saveTokens(
          tokens.access_token,
          tokens.refresh_token
        );
        if (!saved) {
          await clearTokens();
          this.notifyAuthExpired();
          return null;
        }

        this.notifyTokenRefreshed(tokens.access_token);
        return tokens.access_token;
      } catch {
        await clearTokens();
        this.notifyAuthExpired();
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  /**
   * Constructs the absolute URL from endpoint and optional query params.
   * Enforces strict security by prohibiting tokens in query strings.
   */
  private buildUrl(
    endpoint: string,
    params?: Record<string, string | number | boolean | undefined | null>,
    baseUrlOverride?: string
  ): string {
    const trimmedEndpoint = endpoint.trim();
    const isAbsolute = this.isAbsoluteUrlEndpoint(trimmedEndpoint);
    const nativeRelease = isNativeReleaseMode();

    if (isAbsolute && nativeRelease) {
      validateReleaseApiUrl(trimmedEndpoint, { allowQueryAndFragment: true });
    }

    const baseUrl = isAbsolute
      ? ''
      : (baseUrlOverride ?? this.getBaseUrl()).replace(/\/+$/, '');
    let fullUrl = isAbsolute
      ? trimmedEndpoint
      : `${baseUrl}/${trimmedEndpoint.replace(/^\/+/, '')}`;

    if (params) {
      const searchParams = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          // Security constraint: never allow tokens or credentials in query parameters
          const lowerKey = key.toLowerCase();
          if (
            lowerKey.includes('token') ||
            lowerKey.includes('secret') ||
            lowerKey.includes('password')
          ) {
            throw new ApiError({
              message: `Security violation: Sensitive parameter "${key}" cannot be passed in URL query parameters.`,
              isNetworkError: false,
            });
          }
          searchParams.append(key, String(value));
        }
      }
      const queryString = searchParams.toString();
      if (queryString) {
        fullUrl += (fullUrl.includes('?') ? '&' : '?') + queryString;
      }
    }

    if (nativeRelease) {
      validateReleaseApiUrl(fullUrl, { allowQueryAndFragment: true });
    }

    return fullUrl;
  }

  /**
   * Extracts a readable, informative error message from backend error responses,
   * supporting FastAPI's standard `{ detail: "..." }` and validation `{ detail: [...] }` formats.
   */
  private extractErrorMessage(
    data: any,
    status: number,
    statusText: string
  ): string {
    if (data && typeof data === 'object') {
      // 1. Standard FastAPI string detail
      if (typeof data.detail === 'string') {
        return data.detail;
      }
      // 2. FastAPI validation error array: [{ loc: ["body", "password"], msg: "..." }]
      if (Array.isArray(data.detail)) {
        const messages = data.detail
          .map((item: any) => {
            if (typeof item === 'string') return item;
            if (item && typeof item === 'object' && item.msg) {
              const field = Array.isArray(item.loc)
                ? item.loc[item.loc.length - 1]
                : '';
              return field ? `${field}: ${item.msg}` : item.msg;
            }
            return JSON.stringify(item);
          })
          .filter(Boolean);
        if (messages.length > 0) {
          return messages.join('; ');
        }
      }
      // 3. Common alternative keys
      if (typeof data.message === 'string') {
        return data.message;
      }
      if (typeof data.error === 'string') {
        return data.error;
      }
    } else if (typeof data === 'string' && data.trim()) {
      return data;
    }

    return statusText || `HTTP ${status} error`;
  }

  private isFailoverGatewayResponse(
    baseUrl: string | null,
    response: Response,
    contentType: string
  ): boolean {
    if (!baseUrl || !isEphemeralTunnelUrl(baseUrl)) {
      return false;
    }
    // Cloudflare returns 530 when an ephemeral tunnel unregisters, or non-JSON 502/504 HTML pages when down
    if (response.status === 530) {
      return true;
    }
    return (
      (response.status === 502 || response.status === 504) &&
      !contentType.includes('application/json')
    );
  }

  private async performFetchAttempt(
    url: string,
    method: HttpMethod,
    headers: Record<string, string>,
    requestBody: any,
    attemptTimeoutMs: number,
    totalTimeoutMs: number,
    externalSignal?: AbortSignal
  ): Promise<{ response?: Response; error?: ApiError; wasCallerAbort?: boolean }> {
    if (externalSignal?.aborted) {
      return {
        wasCallerAbort: true,
        error: new ApiError({
          message: 'Request was aborted',
          isTimeout: false,
          isNetworkError: false,
        }),
      };
    }

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let timedOut = false;

    const clearAttemptTimeout = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    if (attemptTimeoutMs > 0) {
      timeoutId = setTimeout(() => {
        timeoutId = null;
        timedOut = true;
        controller.abort();
      }, attemptTimeoutMs);
    }

    const onExternalAbort = () => {
      clearAttemptTimeout();
      controller.abort();
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        clearAttemptTimeout();
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort);
      }
    }

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: requestBody,
        signal: controller.signal,
      });
      if (externalSignal?.aborted && !timedOut) {
        return {
          wasCallerAbort: true,
          error: new ApiError({
            message: 'Request was aborted',
            isTimeout: false,
            isNetworkError: false,
          }),
        };
      }
      return { response };
    } catch (err: any) {
      if (externalSignal?.aborted && !timedOut) {
        return {
          wasCallerAbort: true,
          error: new ApiError({
            message: 'Request was aborted',
            isTimeout: false,
            isNetworkError: false,
          }),
        };
      }
      if (timedOut || controller.signal.aborted) {
        return {
          error: new ApiError({
            message: `Request timed out after ${totalTimeoutMs}ms`,
            isTimeout: true,
            isNetworkError: true,
          }),
        };
      }
      return {
        error: new ApiError({
          message: err?.message || 'Network request failed',
          isNetworkError: true,
          isTimeout: false,
        }),
      };
    } finally {
      clearAttemptTimeout();
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private async handleHttpResponse<T>(
    response: Response,
    contentType: string,
    endpoint: string,
    options: RequestOptions & { method?: HttpMethod },
    tokenUsed: string | null
  ): Promise<T> {
    let responseData: any = null;

    if (contentType.includes('application/json')) {
      try {
        responseData = await response.json();
      } catch {
        responseData = null;
      }
    } else {
      try {
        const text = await response.text();
        if (text) {
          try {
            responseData = JSON.parse(text);
          } catch {
            responseData = text;
          }
        }
      } catch {
        responseData = null;
      }
    }

    if (!response.ok) {
      // 401 Interceptor: Attempt token refresh and retry once for eligible authenticated requests
      const canAttemptRefresh =
        response.status === 401 &&
        !options._retry &&
        !options.skipAuthRefresh &&
        !this.isAuthLifecycleEndpoint(endpoint) &&
        Boolean(tokenUsed);

      if (canAttemptRefresh) {
        const newAccessToken = await this.refreshTokensSingleFlight(tokenUsed);
        if (newAccessToken) {
          // Retry the original request ONCE with the newly issued access token
          const nextHeaders: Record<string, string> = {
            ...(options.headers || {}),
            Authorization: `Bearer ${newAccessToken}`,
          };
          delete nextHeaders['authorization'];

          const retryOptions: RequestOptions & {
            method?: HttpMethod;
            _retry?: boolean;
          } = {
            ...options,
            token: newAccessToken,
            headers: nextHeaders,
            _retry: true,
          };
          return this.request<T>(endpoint, retryOptions);
        }
      }

      const errorMessage = this.extractErrorMessage(
        responseData,
        response.status,
        response.statusText
      );
      throw new ApiError({
        message: errorMessage,
        status: response.status,
        statusText: response.statusText,
        data: responseData,
        isNetworkError: false,
        isTimeout: false,
      });
    }

    if (response.status === 204 || responseData === null) {
      return {} as T;
    }

    return responseData as T;
  }

  /**
   * Core request dispatcher handling serialization, headers, timeouts,
   * AbortController signals, candidate base URL failover, response parsing,
   * and automatic 401 token refresh retries.
   */
  public async request<T = any>(
    endpoint: string,
    options: RequestOptions & { method?: HttpMethod } = {}
  ): Promise<T> {
    const method: HttpMethod = options.method || 'GET';
    const totalTimeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const isAbsoluteEndpoint = this.isAbsoluteUrlEndpoint(endpoint);
    if (isNativeReleaseMode()) {
      if (!this.customBaseUrl) {
        // Ensure release requests fail closed while global release configuration is invalid.
        getApiBaseUrlCandidates();
      } else {
        validateReleaseApiUrl(this.customBaseUrl);
      }
      if (isAbsoluteEndpoint) {
        validateReleaseApiUrl(endpoint, { allowQueryAndFragment: true });
      }
    }

    const candidateBaseUrls: Array<string | null> = isAbsoluteEndpoint
      ? [null]
      : this.getOrderedCandidateBaseUrls();

    // Validate endpoint/query parameter security up front before preparing auth headers
    const candidateUrls = candidateBaseUrls.map((baseUrl) =>
      baseUrl
        ? this.buildUrl(endpoint, options.params, baseUrl)
        : this.buildUrl(endpoint, options.params)
    );

    // Prepare headers & body once
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.headers,
    };

    let requestBody: any = undefined;
    if (options.body !== undefined && options.body !== null) {
      if (typeof options.body === 'object') {
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        requestBody = JSON.stringify(options.body);
      } else {
        requestBody = String(options.body);
      }
    }

    // Attach Bearer token to Authorization header if supplied or stored in SecureStore
    let tokenUsed: string | null = options.token || null;

    if (!tokenUsed) {
      const explicitAuth = headers['Authorization'] || headers['authorization'];
      if (explicitAuth) {
        const match = explicitAuth.match(/^Bearer\s+(.*)$/i);
        if (match) {
          tokenUsed = match[1];
        }
      } else if (!this.isAuthLifecycleEndpoint(endpoint)) {
        try {
          const storedAccessToken = await getAccessToken();
          if (storedAccessToken) {
            tokenUsed = storedAccessToken;
            headers['Authorization'] = `Bearer ${storedAccessToken}`;
          }
        } catch {
          // Storage read error should not crash request initiation
        }
      }
    } else if (!headers['Authorization']) {
      headers['Authorization'] = `Bearer ${tokenUsed}`;
    }

    const startTime = Date.now();
    let lastNetworkError: ApiError | null = null;
    let fallbackGatewayResponse: { response: Response; contentType: string } | null = null;

    for (let i = 0; i < candidateUrls.length; i++) {
      const baseUrl = candidateBaseUrls[i];
      const url = candidateUrls[i];
      const hasMoreCandidates = i < candidateUrls.length - 1;

      if (options.signal?.aborted) {
        throw new ApiError({
          message: 'Request was aborted',
          isTimeout: false,
          isNetworkError: false,
        });
      }

      let attemptTimeoutMs = totalTimeoutMs;
      if (totalTimeoutMs > 0) {
        const remainingMs = totalTimeoutMs - (Date.now() - startTime);
        if (remainingMs <= 0) {
          throw new ApiError({
            message: `Request timed out after ${totalTimeoutMs}ms`,
            isTimeout: true,
            isNetworkError: true,
          });
        }
        attemptTimeoutMs =
          hasMoreCandidates && totalTimeoutMs <= 15000
            ? Math.max(1, Math.min(remainingMs, Math.floor(remainingMs * 0.55)))
            : remainingMs;
      }

      const attempt = await this.performFetchAttempt(
        url,
        method,
        headers,
        requestBody,
        attemptTimeoutMs,
        totalTimeoutMs,
        options.signal
      );

      if (attempt.error) {
        lastNetworkError = attempt.error;
        if (!isAbsoluteEndpoint && baseUrl && this.resolvedBaseUrl === baseUrl) {
          this.resolvedBaseUrl = null;
        }
        if (attempt.wasCallerAbort) {
          throw attempt.error;
        }
        if (hasMoreCandidates) {
          continue;
        }
        break;
      }

      const response = attempt.response!;
      const contentType = response.headers.get('content-type') || '';

      if (hasMoreCandidates && this.isFailoverGatewayResponse(baseUrl, response, contentType)) {
        if (!isAbsoluteEndpoint && baseUrl && this.resolvedBaseUrl === baseUrl) {
          this.resolvedBaseUrl = null;
        }
        fallbackGatewayResponse = { response, contentType };
        continue;
      }

      if (!isAbsoluteEndpoint && baseUrl && candidateBaseUrls.length > 1) {
        this.resolvedBaseUrl = baseUrl;
      }

      return this.handleHttpResponse<T>(
        response,
        contentType,
        endpoint,
        options,
        tokenUsed
      );
    }

    if (lastNetworkError) {
      throw lastNetworkError;
    }

    if (fallbackGatewayResponse) {
      return this.handleHttpResponse<T>(
        fallbackGatewayResponse.response,
        fallbackGatewayResponse.contentType,
        endpoint,
        options,
        tokenUsed
      );
    }

    throw new ApiError({
      message: 'Network request failed',
      isNetworkError: true,
      isTimeout: false,
    });
  }

  /**
   * Perform an HTTP GET request
   */
  public async get<T = any>(
    endpoint: string,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  /**
   * Perform an HTTP POST request
   */
  public async post<T = any>(
    endpoint: string,
    body?: any,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'POST', body });
  }

  /**
   * Perform an HTTP PUT request
   */
  public async put<T = any>(
    endpoint: string,
    body?: any,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'PUT', body });
  }

  /**
   * Perform an HTTP PATCH request
   */
  public async patch<T = any>(
    endpoint: string,
    body?: any,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'PATCH', body });
  }

  /**
   * Perform an HTTP DELETE request
   */
  public async delete<T = any>(
    endpoint: string,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }
}

/**
 * Singleton API Client instance
 */
export const apiClient = new ApiClient();
