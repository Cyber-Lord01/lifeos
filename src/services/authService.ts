import { API_ENDPOINTS } from '../constants/api';
import { apiClient, ApiClient } from './apiClient';

/**
 * Registration request payload.
 * Matches FastAPI backend `UserCreate` schema.
 */
export interface RegisterRequest {
  email: string;
  full_name: string;
  password: string;
}

/**
 * Login request payload.
 * Matches FastAPI backend `UserLogin` schema.
 */
export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Refresh token request payload.
 * Matches FastAPI backend `RefreshTokenRequest` schema.
 */
export interface RefreshTokenRequest {
  refresh_token: string;
}

/**
 * Logout request payload.
 * If `refresh_token` is specified, backend revokes that specific session.
 * If omitted, backend revokes all active refresh sessions for the authenticated user.
 */
export interface LogoutRequest {
  refresh_token?: string;
}

/**
 * Authentication tokens response.
 * Matches FastAPI backend `Token` schema.
 */
export interface AuthTokensResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

/**
 * Authenticated user response.
 * Matches FastAPI backend `UserResponse` schema.
 */
export interface UserResponse {
  id: number;
  email: string;
  full_name: string;
  is_active: boolean;
  is_verified: boolean;
  created_at: string;
}

/**
 * Generic logout acknowledgment response.
 */
export interface LogoutResponse {
  message: string;
}

/**
 * Dedicated Authentication API Service for LifeOS.
 * Provides typed methods for all backend authentication endpoints.
 */
export class AuthService {
  constructor(private client: ApiClient = apiClient) {}

  /**
   * Register a new user account with Argon2id password hashing.
   * Calls POST /api/v1/auth/register
   */
  public async register(payload: RegisterRequest): Promise<UserResponse> {
    return this.client.post<UserResponse>(API_ENDPOINTS.AUTH_REGISTER, payload);
  }

  /**
   * Authenticate user credentials and return access + refresh tokens.
   * Calls POST /api/v1/auth/login
   */
  public async login(payload: LoginRequest): Promise<AuthTokensResponse> {
    return this.client.post<AuthTokensResponse>(API_ENDPOINTS.AUTH_LOGIN, payload);
  }

  /**
   * Rotate a refresh token and issue a fresh access + refresh token pair.
   * Calls POST /api/v1/auth/refresh
   */
  public async refreshToken(payload: RefreshTokenRequest): Promise<AuthTokensResponse> {
    return this.client.post<AuthTokensResponse>(API_ENDPOINTS.AUTH_REFRESH, payload);
  }

  /**
   * Retrieve the profile of the currently authenticated active user.
   * Calls GET /api/v1/auth/me
   */
  public async getCurrentUser(accessToken: string): Promise<UserResponse> {
    return this.client.get<UserResponse>(API_ENDPOINTS.AUTH_ME, {
      token: accessToken,
    });
  }

  /**
   * Invalidate active refresh token(s) and terminate user session.
   * Calls POST /api/v1/auth/logout
   *
   * @param accessToken - Bearer access token required for endpoint authentication
   * @param payload - Optional specific refresh token to revoke.
   */
  public async logout(
    accessToken: string,
    payload?: LogoutRequest
  ): Promise<LogoutResponse> {
    const body = payload?.refresh_token ? { refresh_token: payload.refresh_token } : undefined;
    return this.client.post<LogoutResponse>(API_ENDPOINTS.AUTH_LOGOUT, body, {
      token: accessToken,
    });
  }
}

/**
 * Default singleton AuthService instance
 */
export const authService = new AuthService();

/**
 * Direct functional exports for convenient imports
 */
export const register = (payload: RegisterRequest) => authService.register(payload);
export const login = (payload: LoginRequest) => authService.login(payload);
export const refreshToken = (payload: RefreshTokenRequest) => authService.refreshToken(payload);
export const getCurrentUser = (accessToken: string) => authService.getCurrentUser(accessToken);
export const logout = (accessToken: string, payload?: LogoutRequest) =>
  authService.logout(accessToken, payload);
