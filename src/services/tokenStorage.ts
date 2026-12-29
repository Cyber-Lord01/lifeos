import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Storage keys for authentication tokens in SecureStore.
 * Kept separate and explicitly namespaced to avoid key collisions.
 */
export const ACCESS_TOKEN_KEY = 'lifeos_auth_access_token';
export const REFRESH_TOKEN_KEY = 'lifeos_auth_refresh_token';

/**
 * Abstract interface for token storage backends.
 * Allows strict separation between native hardware-backed storage (SecureStore)
 * and web/test environments (memory-only fallback).
 */
export interface TokenStorageDriver {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
  clear?(): Promise<void>;
}

/**
 * Native SecureStore Driver:
 *
 * Uses platform-native secure storage APIs provided by `expo-secure-store`:
 * - iOS: Keychain Services with kSecAttrAccessibleWhenUnlocked accessibility.
 *   On devices with a Secure Enclave, encryption keys are protected in hardware.
 * - Android: Android Keystore system with EncryptedSharedPreferences (AES-256 GCM).
 *   Hardware-backing (TEE / StrongBox) is utilized when supported by device hardware.
 *
 * Security limitations & platform boundaries:
 * - Hardware protection depends on device capabilities: Emulators and low-end devices
 *   without TEE/StrongBox fallback to software-backed keystores.
 * - Rooted Android or jailbroken iOS devices: Operating system sandboxes can be bypassed
 *   by superuser processes, memory dumpers, or kernel hooks. The client application cannot
 *   guarantee cryptographic security on compromised operating systems.
 * - Multi-key operations: Neither iOS Keychain nor Android Keystore provides ACID multi-key
 *   transactions. Key updates are executed sequentially.
 * - Storage boundary: Never writes tokens to unencrypted AsyncStorage or browser localStorage.
 */
export class NativeSecureStoreDriver implements TokenStorageDriver {
  async getItem(key: string): Promise<string | null> {
    return await SecureStore.getItemAsync(key);
  }

  async setItem(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED,
    });
  }

  async deleteItem(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(key);
  }
}

/**
 * Web and Automated Test In-Memory Driver:
 *
 * Tokens exist solely within a private, volatile JavaScript Map in process memory.
 *
 * Security characteristics & limitations:
 * - Ephemeral lifetime: Tokens vanish completely whenever the page reloads, tab closes,
 *   or the JavaScript runtime terminates. They do NOT persist across application restarts.
 * - Non-persistent storage: Avoids writing tokens to web localStorage, sessionStorage,
 *   cookies, or IndexedDB, mitigating offline persistent token exfiltration.
 * - XSS exposure: In-memory variables are NOT immune to active Cross-Site Scripting (XSS).
 *   Any malicious script executing within the same JavaScript context / DOM environment
 *   can access in-memory data. Web deployments require robust CSP and input sanitization.
 */
export class InMemoryTokenStorageDriver implements TokenStorageDriver {
  private memoryStore = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.memoryStore.has(key) ? this.memoryStore.get(key)! : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.memoryStore.set(key, value);
  }

  async deleteItem(key: string): Promise<void> {
    this.memoryStore.delete(key);
  }

  async clear(): Promise<void> {
    this.memoryStore.clear();
  }

  getMemoryStoreSize(): number {
    return this.memoryStore.size;
  }
}

/**
 * Web Persistent Storage Driver:
 *
 * Uses browser `window.localStorage` so Web/PWA users stay signed in across
 * browser restarts and tab closes until they explicitly sign out or their
 * 30-day refresh token expires. Falls back safely to in-memory Map when
 * `localStorage` is unavailable (e.g. private browsing restrictions or SSR).
 */
export class WebPersistentTokenStorageDriver implements TokenStorageDriver {
  private fallbackStore = new Map<string, string>();

  private getLocalStorage(): Storage | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch {
      // Ignore storage access errors
    }
    return null;
  }

  async getItem(key: string): Promise<string | null> {
    const ls = this.getLocalStorage();
    if (ls) {
      try {
        return ls.getItem(key);
      } catch {
        // Fall through to memory fallback
      }
    }
    return this.fallbackStore.has(key) ? this.fallbackStore.get(key)! : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.fallbackStore.set(key, value);
    const ls = this.getLocalStorage();
    if (ls) {
      try {
        ls.setItem(key, value);
      } catch {
        // Quota or privacy-mode error — keep in-memory copy
      }
    }
  }

  async deleteItem(key: string): Promise<void> {
    this.fallbackStore.delete(key);
    const ls = this.getLocalStorage();
    if (ls) {
      try {
        ls.removeItem(key);
      } catch {
        // Ignore
      }
    }
  }

  async clear(): Promise<void> {
    this.fallbackStore.clear();
    const ls = this.getLocalStorage();
    if (ls) {
      try {
        ls.removeItem(ACCESS_TOKEN_KEY);
        ls.removeItem(REFRESH_TOKEN_KEY);
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Resolves the default storage driver based on platform.
 * Web platforms default to WebPersistentTokenStorageDriver (localStorage + memory fallback).
 * Native iOS/Android platforms default to NativeSecureStoreDriver.
 */
export function resolveDefaultDriver(): TokenStorageDriver {
  if (typeof Platform !== 'undefined' && Platform.OS === 'web') {
    return new WebPersistentTokenStorageDriver();
  }
  return new NativeSecureStoreDriver();
}

// Active driver instance
let activeDriver: TokenStorageDriver = resolveDefaultDriver();

/**
 * Retrieve the active token storage driver.
 */
export function getStorageDriver(): TokenStorageDriver {
  return activeDriver;
}

/**
 * Set a custom storage driver (primarily for testing and platform override).
 */
export function setStorageDriver(driver: TokenStorageDriver): void {
  activeDriver = driver;
}

/**
 * Reset driver to platform default.
 */
export function resetStorageDriver(): void {
  activeDriver = resolveDefaultDriver();
}

/**
 * Save the access token securely.
 * Never logs token values.
 */
export async function saveAccessToken(token: string): Promise<boolean> {
  if (!token || typeof token !== 'string') {
    return false;
  }
  try {
    await activeDriver.setItem(ACCESS_TOKEN_KEY, token);
    return true;
  } catch {
    console.warn('[LifeOS TokenStorage] Failed to save access token.');
    return false;
  }
}

/**
 * Retrieve the current access token.
 * Returns null if not present or on error.
 */
export async function getAccessToken(): Promise<string | null> {
  try {
    const token = await activeDriver.getItem(ACCESS_TOKEN_KEY);
    return token && typeof token === 'string' ? token : null;
  } catch {
    console.warn('[LifeOS TokenStorage] Failed to retrieve access token.');
    return null;
  }
}

/**
 * Save the refresh token securely.
 * Never logs token values.
 */
export async function saveRefreshToken(token: string): Promise<boolean> {
  if (!token || typeof token !== 'string') {
    return false;
  }
  try {
    await activeDriver.setItem(REFRESH_TOKEN_KEY, token);
    return true;
  } catch {
    console.warn('[LifeOS TokenStorage] Failed to save refresh token.');
    return false;
  }
}

/**
 * Retrieve the current refresh token.
 * Returns null if not present or on error.
 */
export async function getRefreshToken(): Promise<string | null> {
  try {
    const token = await activeDriver.getItem(REFRESH_TOKEN_KEY);
    return token && typeof token === 'string' ? token : null;
  } catch {
    console.warn('[LifeOS TokenStorage] Failed to retrieve refresh token.');
    return null;
  }
}

/**
 * Save both access and refresh tokens with best-effort rollback protection.
 *
 * NOTE ON ATOMICITY:
 * expo-secure-store (and the underlying OS Keychain / Keystore) does NOT support
 * multi-key atomic transactions. Therefore, true transactional atomicity across
 * multiple keys cannot be established.
 *
 * To mitigate inconsistent or desynchronized token states:
 * 1. Both previous token values are retrieved before any write operation occurs.
 *    If reading previous state fails, the save is aborted immediately without writing.
 * 2. The access token is written first. If this fails, the function returns false.
 * 3. The refresh token is written second. If this fails, the service attempts to
 *    restore both access and refresh keys to their previous values.
 * 4. If rollback itself encounters an error, the failure is reported without exposing token values.
 */
export async function saveTokens(
  accessToken: string,
  refreshToken: string
): Promise<boolean> {
  if (
    !accessToken ||
    !refreshToken ||
    typeof accessToken !== 'string' ||
    typeof refreshToken !== 'string'
  ) {
    return false;
  }

  // 1. Retrieve both previous token values before modifying storage.
  // If reading previous state fails, abort without writing either new token.
  let prevAccessToken: string | null = null;
  let prevRefreshToken: string | null = null;
  try {
    prevAccessToken = await activeDriver.getItem(ACCESS_TOKEN_KEY);
    prevRefreshToken = await activeDriver.getItem(REFRESH_TOKEN_KEY);
  } catch {
    console.warn(
      '[LifeOS TokenStorage] Failed to retrieve previous token state; aborting saveTokens.'
    );
    return false;
  }

  // 2. Attempt to save access token first
  try {
    await activeDriver.setItem(ACCESS_TOKEN_KEY, accessToken);
  } catch {
    console.warn('[LifeOS TokenStorage] Failed to save access token in saveTokens.');
    return false;
  }

  // 3. Attempt to save refresh token
  try {
    await activeDriver.setItem(REFRESH_TOKEN_KEY, refreshToken);
    return true;
  } catch {
    console.warn(
      '[LifeOS TokenStorage] Failed to save refresh token in saveTokens. Attempting rollback of previous token state.'
    );
    // Rollback: attempt to restore previous access and refresh token values
    let rollbackFailed = false;

    try {
      if (prevAccessToken !== null) {
        await activeDriver.setItem(ACCESS_TOKEN_KEY, prevAccessToken);
      } else {
        await activeDriver.deleteItem(ACCESS_TOKEN_KEY);
      }
    } catch {
      rollbackFailed = true;
    }

    try {
      if (prevRefreshToken !== null) {
        await activeDriver.setItem(REFRESH_TOKEN_KEY, prevRefreshToken);
      } else {
        await activeDriver.deleteItem(REFRESH_TOKEN_KEY);
      }
    } catch {
      rollbackFailed = true;
    }

    if (rollbackFailed) {
      console.warn(
        '[LifeOS TokenStorage] Rollback failed after partial token save. Storage may be in an inconsistent state.'
      );
    }
    return false;
  }
}

/**
 * Remove both access and refresh tokens securely.
 *
 * Attempts deletion of both tokens even if one deletion fails.
 * Determines whether each individual deletion succeeded and returns true
 * ONLY when both deletions succeed. Partial failures are safely handled and logged.
 */
export async function clearTokens(): Promise<boolean> {
  let accessDeleted = false;
  let refreshDeleted = false;

  try {
    await activeDriver.deleteItem(ACCESS_TOKEN_KEY);
    accessDeleted = true;
  } catch {
    console.warn(
      '[LifeOS TokenStorage] Failed to delete access token during clearTokens.'
    );
  }

  try {
    await activeDriver.deleteItem(REFRESH_TOKEN_KEY);
    refreshDeleted = true;
  } catch {
    console.warn(
      '[LifeOS TokenStorage] Failed to delete refresh token during clearTokens.'
    );
  }

  if (accessDeleted && refreshDeleted) {
    return true;
  }

  console.warn(
    `[LifeOS TokenStorage] Partial or complete failure clearing tokens (accessDeleted: ${accessDeleted}, refreshDeleted: ${refreshDeleted}).`
  );
  return false;
}
