import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Port where the LifeOS FastAPI backend operates in development
 */
export const DEFAULT_BACKEND_PORT = 8000;

/**
 * Default public production API base URL
 */
export const DEFAULT_PRODUCTION_API_URL = 'https://api.lifeos.app';

/**
 * Resolves the host IP address of the development laptop/machine when running
 * on a physical mobile device via Expo Go or development client.
 * Inspects Metro bundler host URIs provided by Expo Constants.
 */
/**
 * Extracts a usable non-loopback host/IP string from an Expo hostUri/debuggerHost value.
 */
function extractHostFromUri(rawUri: unknown): string | null {
  if (typeof rawUri !== 'string' || rawUri.trim().length === 0) {
    return null;
  }
  const trimmed = rawUri.trim();
  try {
    const withScheme = trimmed.includes('://') ? trimmed : `http://${trimmed}`;
    const host = new URL(withScheme).hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
    }
  } catch {
    const ip = trimmed.split(':')[0];
    if (ip && ip !== 'localhost' && ip !== '127.0.0.1') {
      return ip;
    }
  }
  return null;
}

function getDevMachineHostIp(): string | null {
  try {
    const hostUri =
      Constants.expoConfig?.hostUri ||
      (Constants as any).manifest?.debuggerHost ||
      (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
      (Constants as any).manifest2?.extra?.expoClient?.hostUri;

    return extractHostFromUri(hostUri);
  } catch {
    // Constants may not be initialized in non-standard environments
  }
  return null;
}

/**
 * Returns true if the URL points to an ephemeral dev tunnel (e.g. trycloudflare.com)
 * whose hostname can expire server-side across idle periods or dev restarts.
 */
export function isEphemeralTunnelUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host.endsWith('.trycloudflare.com') ||
      host.endsWith('.ngrok-free.app') ||
      host.endsWith('.ngrok.io')
    );
  } catch {
    return false;
  }
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host.endsWith('.local')
  ) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  return false;
}

function getWebLocationInfo(): { protocol: string; hostname: string } | null {
  try {
    if (Platform.OS !== 'web') {
      return null;
    }
    const loc = (globalThis as any)?.window?.location;
    if (
      loc &&
      typeof loc.protocol === 'string' &&
      typeof loc.hostname === 'string' &&
      loc.hostname.trim().length > 0
    ) {
      return {
        protocol: loc.protocol.toLowerCase(),
        hostname: loc.hostname.trim(),
      };
    }
  } catch {
    // Location access may fail in restricted browser contexts
  }
  return null;
}

function getWebSameHostBackendUrl(isDevMode: boolean): string | null {
  const loc = getWebLocationInfo();
  if (!loc || loc.protocol !== 'http:') {
    return null;
  }
  if (!isDevMode && !isLocalOrPrivateHost(loc.hostname)) {
    return null;
  }
  const normalizedHost =
    loc.hostname === '0.0.0.0' || loc.hostname === '::'
      ? 'localhost'
      : loc.hostname.includes(':') && !loc.hostname.startsWith('[')
        ? `[${loc.hostname}]`
        : loc.hostname;
  return `http://${normalizedHost}:${DEFAULT_BACKEND_PORT}`;
}

function pushUniqueUrl(list: string[], candidate: string | null | undefined): void {
  if (!candidate) return;
  const normalized = candidate.trim().replace(/\/+$/, '');
  if (normalized && !list.includes(normalized)) {
    list.push(normalized);
  }
}

/**
 * Resolves the appropriate backend API base URL based on environment,
 * device type (emulator vs physical device), and operating platform.
 *
 * Precedence:
 * 1. Explicit EXPO_PUBLIC_API_URL environment variable (if defined)
 * 2. Production mode (__DEV__ === false): DEFAULT_PRODUCTION_API_URL
 * 3. Physical Android / iOS device: http://<laptop-lan-ip>:8000 (auto-derived from hostUri)
 * 4. Android Emulator: http://10.0.2.2:8000
 * 5. iOS Simulator / Desktop Web: http://localhost:8000
 */
/**
 * Returns ordered, deduplicated API base URL candidates for the current runtime so
 * ApiClient can automatically fail over when an ephemeral dev tunnel expires or a LAN URL changes.
 */
export function getApiBaseUrlCandidates(): string[] {
  const rawEnvUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '') || '';
  const isDevMode = typeof __DEV__ === 'undefined' || __DEV__;
  const webLoc = getWebLocationInfo();
  const webSameHostUrl = getWebSameHostBackendUrl(isDevMode);
  const isPhysicalDevice = Constants.isDevice === true;
  const devHostIp = getDevMachineHostIp();
  const devHostUrl = devHostIp ? `http://${devHostIp}:${DEFAULT_BACKEND_PORT}` : null;
  const candidates: string[] = [];

  // 1. Web runtime: when served over plain HTTP (e.g. http://10.94.109.1:8081 or http://localhost:8081),
  // prefer the same-host :8000 backend over ephemeral quick tunnels that expire unpredictably.
  if (Platform.OS === 'web') {
    if (webSameHostUrl) {
      if (rawEnvUrl && !isEphemeralTunnelUrl(rawEnvUrl)) {
        pushUniqueUrl(candidates, rawEnvUrl);
      }
      pushUniqueUrl(candidates, webSameHostUrl);
      pushUniqueUrl(candidates, rawEnvUrl);
      pushUniqueUrl(candidates, devHostUrl);
      return candidates;
    }

    if (rawEnvUrl) {
      pushUniqueUrl(candidates, rawEnvUrl);
    }
    if (!isDevMode) {
      pushUniqueUrl(candidates, DEFAULT_PRODUCTION_API_URL);
      return candidates;
    }
    if (!webLoc || webLoc.protocol !== 'https:' || isLocalOrPrivateHost(webLoc.hostname)) {
      pushUniqueUrl(candidates, `http://localhost:${DEFAULT_BACKEND_PORT}`);
    }
    if (candidates.length === 0) {
      pushUniqueUrl(candidates, DEFAULT_PRODUCTION_API_URL);
    }
    return candidates;
  }

  // 2. Production native build
  if (!isDevMode) {
    pushUniqueUrl(candidates, rawEnvUrl || DEFAULT_PRODUCTION_API_URL);
    return candidates;
  }

  // 3. Physical native hardware device in development mode
  if (isPhysicalDevice) {
    pushUniqueUrl(candidates, rawEnvUrl);
    pushUniqueUrl(candidates, devHostUrl);
    if (candidates.length === 0) {
      throw new Error(
        `[LifeOS API Configuration Error]: Running on a physical device (${Platform.OS}) in development mode, ` +
        `but the development machine's LAN IP could not be auto-discovered from Metro bundler hostUri. ` +
        `Localhost cannot be used on a physical device because it points to the phone itself. ` +
        `Please configure the laptop's LAN IP explicitly using the EXPO_PUBLIC_API_URL environment variable ` +
        `(e.g. EXPO_PUBLIC_API_URL=http://<your-laptop-lan-ip>:${DEFAULT_BACKEND_PORT}).`
      );
    }
    return candidates;
  }

  // 4. Android / iOS emulators and local dev environments
  pushUniqueUrl(candidates, rawEnvUrl);
  pushUniqueUrl(candidates, devHostUrl);
  if (Platform.OS === 'android') {
    pushUniqueUrl(candidates, `http://10.0.2.2:${DEFAULT_BACKEND_PORT}`);
  }
  pushUniqueUrl(candidates, `http://localhost:${DEFAULT_BACKEND_PORT}`);
  return candidates;
}

export function getApiBaseUrl(): string {
  return getApiBaseUrlCandidates()[0];
}

/**
 * Computed Base URL for API requests
 */
export const API_BASE_URL = getApiBaseUrl();

/**
 * Standard API Endpoint routes matching LifeOS FastAPI v1 backend
 */
export const API_ENDPOINTS = {
  // Authentication endpoints
  AUTH_REGISTER: '/api/v1/auth/register',
  AUTH_LOGIN: '/api/v1/auth/login',
  AUTH_REFRESH: '/api/v1/auth/refresh',
  AUTH_ME: '/api/v1/auth/me',
  AUTH_LOGOUT: '/api/v1/auth/logout',

  // Task endpoints
  TASKS: '/api/v1/tasks/',
  TASKS_SYNC: '/api/v1/tasks/sync',
  TASK_BY_ID: (id: string | number) => `/api/v1/tasks/${id}`,
  TASK_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/tasks/by-client-id/${encodeURIComponent(clientId)}`,

  // Calendar endpoints
  CALENDAR_EVENTS: '/api/v1/calendar/events/',
  CALENDAR_EVENTS_SYNC: '/api/v1/calendar/events/sync',
  CALENDAR_EVENT_BY_ID: (id: string | number) => `/api/v1/calendar/events/${id}`,
  CALENDAR_EVENT_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/calendar/events/by-client-id/${encodeURIComponent(clientId)}`,

  // Finance endpoints
  FINANCE_TRANSACTIONS: '/api/v1/finance/transactions',
  FINANCE_TRANSACTION_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/finance/transactions/by-client-id/${encodeURIComponent(clientId)}`,
  FINANCE_BILLS: '/api/v1/finance/bills',
  FINANCE_BILL_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/finance/bills/by-client-id/${encodeURIComponent(clientId)}`,
  FINANCE_BILL_PAY_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/finance/bills/by-client-id/${encodeURIComponent(clientId)}/pay`,
  FINANCE_SUBSCRIPTIONS: '/api/v1/finance/subscriptions',
  FINANCE_SUBSCRIPTION_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/finance/subscriptions/by-client-id/${encodeURIComponent(clientId)}`,
  FINANCE_BUDGETS: '/api/v1/finance/budgets',
  FINANCE_BUDGET_BY_CLIENT_ID: (clientId: string) =>
    `/api/v1/finance/budgets/by-client-id/${encodeURIComponent(clientId)}`,
  FINANCE_SUMMARY: '/api/v1/finance/summary',
  FINANCE_SYNC: '/api/v1/finance/sync',

  // AI endpoints
  AI_CHAT: '/api/v1/ai/chat',
  AI_ACTION_CONFIRM: (actionId: string) =>
    `/api/v1/ai/actions/${encodeURIComponent(actionId)}/confirm`,
  AI_ACTION_CANCEL: (actionId: string) =>
    `/api/v1/ai/actions/${encodeURIComponent(actionId)}/cancel`,
  AI_PERMISSIONS: '/api/v1/ai/permissions',
  AI_PREFERENCES: '/api/v1/ai/preferences',
  AI_PROVIDERS: '/api/v1/ai/providers',

  // System endpoints
  HEALTH: '/health',
} as const;

/**
 * Default timeout for HTTP network requests in milliseconds
 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 10000;

/**
 * Extended timeout for live AI chat completion requests in milliseconds
 */
export const AI_CHAT_REQUEST_TIMEOUT_MS = 45000;
