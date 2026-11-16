/**
 * Session orchestration for LifeOS global authentication state.
 *
 * Pure (React-free) functions used by LifeOSContext so that the exact
 * production logic for session restoration, login, registration and logout
 * can be exercised directly by the Node test runner.
 *
 * Never logs access tokens, refresh tokens or passwords.
 */
import {
  authService,
  UserResponse,
  LoginRequest,
  RegisterRequest,
} from './authService';
import { getAccessToken, getRefreshToken, saveTokens, clearTokens } from './tokenStorage';

export type RestoreSessionResult =
  | { status: 'authenticated'; user: UserResponse }
  | { status: 'unauthenticated'; reason: 'no_credentials' | 'invalid_session' | 'error' };

/**
 * Restores a stored session.
 * - No access token: unauthenticated without any network request.
 * - Token present: validated with GET /auth/me. On failure, credentials are cleared.
 */
export async function restoreSession(): Promise<RestoreSessionResult> {
  let token: string | null;
  try {
    token = await getAccessToken();
  } catch {
    await clearTokens();
    return { status: 'unauthenticated', reason: 'error' };
  }

  if (!token) {
    return { status: 'unauthenticated', reason: 'no_credentials' };
  }

  try {
    const user = await authService.getCurrentUser(token);
    return { status: 'authenticated', user };
  } catch {
    console.warn('[LifeOS Session] Stored session validation failed. Clearing credentials.');
    await clearTokens();
    return { status: 'unauthenticated', reason: 'invalid_session' };
  }
}

/**
 * Authenticates credentials, stores the issued token pair and loads the user profile.
 * On any failure after tokens were stored, credentials are cleared so no half-session remains.
 */
export async function loginAndLoadUser(payload: LoginRequest): Promise<UserResponse> {
  const tokens = await authService.login(payload);
  const saved = await saveTokens(tokens.access_token, tokens.refresh_token);
  if (saved === false) {
    await clearTokens();
    throw new Error('Unable to store credentials securely.');
  }
  try {
    return await authService.getCurrentUser(tokens.access_token);
  } catch (err) {
    await clearTokens();
    throw err;
  }
}

/**
 * Registers a new account, then logs in and stores the issued token pair.
 */
export async function registerAndLogin(payload: RegisterRequest): Promise<UserResponse> {
  const user = await authService.register(payload);
  const tokens = await authService.login({ email: payload.email, password: payload.password });
  const saved = await saveTokens(tokens.access_token, tokens.refresh_token);
  if (saved === false) {
    await clearTokens();
    throw new Error('Unable to store credentials securely.');
  }
  return user;
}

export interface LogoutSessionOptions {
  /** Revoke every session of the user instead of only the current refresh token. */
  allSessions?: boolean;
  /** Called first, to flush pending local changes for the active user. Errors are swallowed. */
  flushPendingState?: () => Promise<unknown>;
}

export interface LogoutSessionResult {
  /** True when the backend acknowledged the revocation. */
  remoteRevoked: boolean;
}

/**
 * Ordinary logout:
 * 1. Flushes pending local changes (never deletes persisted user data).
 * 2. Revokes the session on the backend (single session or all sessions).
 * 3. Always clears local tokens, even when the network request fails.
 */
export async function logoutSession(
  options: LogoutSessionOptions = {}
): Promise<LogoutSessionResult> {
  let remoteRevoked = false;

  if (options.flushPendingState) {
    try {
      await options.flushPendingState();
    } catch {
      console.warn('[LifeOS Session] Failed to flush pending state before logout.');
    }
  }

  try {
    const accessToken = await getAccessToken();
    const refreshToken = await getRefreshToken();
    if (accessToken) {
      const payload = options.allSessions
        ? undefined
        : refreshToken
        ? { refresh_token: refreshToken }
        : undefined;
      try {
        await authService.logout(accessToken, payload);
        remoteRevoked = true;
      } catch {
        console.warn('[LifeOS Session] Backend logout failed; clearing local credentials regardless.');
      }
    }
  } catch {
    console.warn('[LifeOS Session] Error reading credentials during logout.');
  } finally {
    await clearTokens();
  }

  return { remoteRevoked };
}
