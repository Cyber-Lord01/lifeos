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

/**
 * Parses an IPv6 address literal (compressed or uncompressed, with or without trailing dotted IPv4)
 * into eight 16-bit integer hextets, or returns null if the string is not a syntactically valid IPv6 literal.
 */
function parseIpv6Hextets(normalizedIp: string): number[] | null {
  if (!normalizedIp.includes(':')) {
    return null;
  }

  let working = normalizedIp;
  const lastColon = working.lastIndexOf(':');
  const tail = working.slice(lastColon + 1);
  let trailingHextets: number[] = [];

  if (tail.includes('.')) {
    const ipv4Match = tail.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!ipv4Match) {
      return null;
    }
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((octet) => octet < 0 || octet > 255)) {
      return null;
    }
    trailingHextets = [
      (octets[0] << 8) | octets[1],
      (octets[2] << 8) | octets[3],
    ];
    working = working.slice(0, lastColon);
    if (!working.endsWith(':')) {
      working += ':';
    }
  }

  const parts = working.split('::');
  if (parts.length > 2) {
    return null;
  }

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(':');
    const nums: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) {
        return null;
      }
      nums.push(parseInt(token, 16));
    }
    return nums;
  };

  if (parts.length === 1) {
    const head = parseSegment(parts[0]);
    if (!head) return null;
    const combined = [...head, ...trailingHextets];
    return combined.length === 8 ? combined : null;
  }

  const head = parseSegment(parts[0]);
  const midTail = parseSegment(parts[1]);
  if (!head || !midTail) return null;
  const totalPresent = head.length + midTail.length + trailingHextets.length;
  if (totalPresent > 8) {
    return null;
  }
  const zerosNeeded = 8 - totalPresent;
  return [
    ...head,
    ...new Array<number>(zerosNeeded).fill(0),
    ...midTail,
    ...trailingHextets,
  ];
}

function hextetsPairToIpv4(high: number, low: number): string {
  return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
}

/**
 * Extracts embedded IPv4 from both IPv4-mapped (::ffff:0:0/96) and
 * deprecated IPv4-compatible (::/96) IPv6 addresses.
 */
function extractMappedIpv4(normalizedIpv6: string): string | null {
  const hextets = parseIpv6Hextets(normalizedIpv6);
  if (!hextets) {
    return null;
  }
  const prefixZeroes =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0;
  if (!prefixZeroes) {
    return null;
  }
  // IPv4-mapped (::ffff:a.b.c.d) or IPv4-compatible (::a.b.c.d)
  if (hextets[5] === 0xffff || hextets[5] === 0) {
    return hextetsPairToIpv4(hextets[6], hextets[7]);
  }
  return null;
}

function isIpv4LoopbackPrivateOrLinkLocal(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) {
    return false;
  }
  const [a, b, c, d] = match.slice(1).map(Number);
  if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) {
    return false;
  }
  if (a === 0 || a === 127) return true; // "this" / unspecified & loopback 127.0.0.0/8
  if (a === 10) return true; // RFC 1918 10.0.0.0/8
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918 172.16.0.0/12
  if (a === 192 && b === 168) return true; // RFC 1918 192.168.0.0/16
  if (a === 169 && b === 254) return true; // Link-local 169.254.0.0/16
  return false;
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) {
    return true;
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local')
  ) {
    return true;
  }

  const ipv6Hextets = parseIpv6Hextets(host);
  if (ipv6Hextets) {
    const allZeroExceptLast =
      ipv6Hextets.slice(0, 7).every((value) => value === 0);
    // Unspecified (::) and Loopback (::1)
    if (allZeroExceptLast && (ipv6Hextets[7] === 0 || ipv6Hextets[7] === 1)) {
      return true;
    }
    // IPv6 Link-Local fe80::/10
    if ((ipv6Hextets[0] & 0xffc0) === 0xfe80) {
      return true;
    }
    // IPv6 Unique-Local fc00::/7
    if ((ipv6Hextets[0] & 0xfe00) === 0xfc00) {
      return true;
    }
    const mappedIpv4 = extractMappedIpv4(host);
    if (mappedIpv4) {
      return isIpv4LoopbackPrivateOrLinkLocal(mappedIpv4);
    }
    return false;
  }

  return isIpv4LoopbackPrivateOrLinkLocal(host);
}

/**
 * Returns true when running in a native release bundle (__DEV__ === false on iOS/Android).
 */
export function isNativeReleaseMode(): boolean {
  const isDevMode = typeof __DEV__ === 'undefined' || __DEV__;
  return Platform.OS !== 'web' && !isDevMode;
}

export interface ValidateReleaseUrlOptions {
  allowQueryAndFragment?: boolean;
}

/**
 * Validates and normalizes an explicit API URL for native release builds (preview & production).
 * Fails closed on missing, malformed, non-HTTPS, credential-bearing, single-label,
 * loopback, private, link-local, or (for base URLs) query/fragment URLs.
 */
export function validateReleaseApiUrl(
  rawUrl: string | undefined,
  options: ValidateReleaseUrlOptions = {}
): string {
  const allowQueryAndFragment = options.allowQueryAndFragment === true;
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    throw new Error(
      '[LifeOS API Configuration Error]: Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL environment variable. ' +
      'Silent fallback to DEFAULT_PRODUCTION_API_URL, localhost, or LAN addresses is disabled.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `[LifeOS API Configuration Error]: Release API URL ("${trimmed}") is not a valid absolute URL.`
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(
      `[LifeOS API Configuration Error]: Release builds require HTTPS for API URLs (received protocol "${parsed.protocol}").`
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      '[LifeOS API Configuration Error]: Release API URLs must not contain embedded username or password credentials.'
    );
  }

  if (
    !allowQueryAndFragment &&
    (parsed.search || parsed.hash || trimmed.includes('?') || trimmed.includes('#'))
  ) {
    throw new Error(
      '[LifeOS API Configuration Error]: Release base API URL must not contain query strings or URL fragments.'
    );
  }

  const normalizedHost = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !normalizedHost ||
    normalizedHost.startsWith('.') ||
    normalizedHost.endsWith('.') ||
    normalizedHost.includes('..') ||
    normalizedHost.includes('%') ||
    /\s/.test(normalizedHost)
  ) {
    throw new Error(
      '[LifeOS API Configuration Error]: Release API URL must specify a valid non-empty hostname.'
    );
  }

  if (isLocalOrPrivateHost(normalizedHost)) {
    throw new Error(
      `[LifeOS API Configuration Error]: Release builds forbid localhost, loopback, private LAN, or link-local API hosts ("${parsed.hostname}").`
    );
  }

  // Reject single-label hostnames (e.g., "https://backend" or "https://intranet:8000")
  const isIpv6 = parseIpv6Hextets(normalizedHost) !== null;
  if (!isIpv6 && !normalizedHost.includes('.')) {
    throw new Error(
      `[LifeOS API Configuration Error]: Release builds forbid single-label API hostnames ("${parsed.hostname}").`
    );
  }

  if (allowQueryAndFragment) {
    return parsed.toString();
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return cleanPath && cleanPath !== '/' ? `${parsed.origin}${cleanPath}` : parsed.origin;
}

function getWebLocationInfo(): { protocol: string; hostname: string; origin: string | null } | null {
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
      const protocol = loc.protocol.toLowerCase();
      const hostname = loc.hostname.trim();
      let origin: string | null = null;
      if (typeof loc.origin === 'string' && loc.origin.trim().length > 0 && loc.origin !== 'null') {
        origin = loc.origin.trim().replace(/\/+$/, '');
      } else {
        const host =
          typeof loc.host === 'string' && loc.host.trim().length > 0
            ? loc.host.trim()
            : `${hostname}${typeof loc.port === 'string' && loc.port.trim().length > 0 ? `:${loc.port.trim()}` : ''}`;
        if (host) {
          origin = `${protocol}//${host}`.replace(/\/+$/, '');
        }
      }
      return {
        protocol,
        hostname,
        origin,
      };
    }
  } catch {
    // Location access may fail in restricted browser contexts
  }
  return null;
}

function getWebSameOriginBackendUrl(isDevMode: boolean): string | null {
  if (Platform.OS !== 'web' || !isDevMode) {
    return null;
  }
  if (process.env.EXPO_PUBLIC_WEB_SAME_ORIGIN_API !== 'true') {
    return null;
  }
  const loc = getWebLocationInfo();
  if (loc?.origin && (loc.protocol === 'http:' || loc.protocol === 'https:')) {
    return loc.origin;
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
 * 1. Web runtime: optional same-origin dev proxy -> same-host :8000 over plain HTTP dev / explicit HTTPS URL in prod
 * 2. Native release mode (__DEV__ === false): strict validated HTTPS EXPO_PUBLIC_API_URL (fail-closed; no fallback)
 * 3. Physical Android / iOS device (dev): EXPO_PUBLIC_API_URL -> http://<laptop-lan-ip>:8000 (from hostUri)
 * 4. Android Emulator (dev): EXPO_PUBLIC_API_URL -> hostUri -> http://10.0.2.2:8000 -> http://localhost:8000
 * 5. iOS Simulator (dev): EXPO_PUBLIC_API_URL -> hostUri -> http://localhost:8000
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
    const webSameOriginUrl = getWebSameOriginBackendUrl(isDevMode);
    pushUniqueUrl(candidates, webSameOriginUrl);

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

  // 2. Native release build (__DEV__ === false): fail closed unless explicit valid HTTPS URL is embedded
  if (!isDevMode) {
    const validatedReleaseUrl = validateReleaseApiUrl(process.env.EXPO_PUBLIC_API_URL);
    pushUniqueUrl(candidates, validatedReleaseUrl);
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

export interface ApiConfigurationStatus {
  isValid: boolean;
  error: Error | null;
}

/**
 * Inspects current API configuration without throwing at module import time.
 */
export function getApiConfigurationStatus(): ApiConfigurationStatus {
  try {
    getApiBaseUrlCandidates();
    return { isValid: true, error: null };
  } catch (err) {
    return {
      isValid: false,
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
}

export function getApiConfigurationError(): Error | null {
  return getApiConfigurationStatus().error;
}

export function getApiBaseUrl(): string {
  return getApiBaseUrlCandidates()[0];
}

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
  AI_TRANSCRIBE: '/api/v1/ai/transcribe',
  AI_PROACTIVE: '/api/v1/ai/proactive',
  AI_CONVERSATIONS: '/api/v1/ai/conversations',
  AI_ACTION_PROPOSE_TASK: '/api/v1/ai/actions/propose-task',
  AI_ACTION_UPDATE: (actionId: string) =>
    `/api/v1/ai/actions/${encodeURIComponent(actionId)}`,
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
