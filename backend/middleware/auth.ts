import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { supabaseAdmin } from '../db/supabaseClient.js';
import type { AuthUser, UserRole } from '../types/auth.js';

interface RoleCacheEntry {
  role: UserRole;
  expiresAt: number;
}

interface TokenCacheEntry {
  user: AuthUser;
  expiresAt: number;
}

const ROLE_CACHE_TTL_MS = Number.parseInt(process.env.AUTH_ROLE_CACHE_TTL_MS || '300000', 10);
const ROLE_CACHE_MAX_ENTRIES = Number.parseInt(process.env.AUTH_ROLE_CACHE_MAX_ENTRIES || '10000', 10);
const DEFAULT_TOKEN_CACHE_TTL_MS = process.env.NODE_ENV === 'test' ? '0' : '30000';
const TOKEN_CACHE_TTL_MS = Number.parseInt(
  process.env.AUTH_TOKEN_CACHE_TTL_MS || DEFAULT_TOKEN_CACHE_TTL_MS,
  10
);
const TOKEN_CACHE_MAX_ENTRIES = Number.parseInt(process.env.AUTH_TOKEN_CACHE_MAX_ENTRIES || '5000', 10);
const roleCache = new Map<string, RoleCacheEntry>();
const tokenAuthCache = new Map<string, TokenCacheEntry>();

const hashToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

const readJwtExpMs = (token: string): number | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
};

const getTokenFromCache = (token: string): AuthUser | null => {
  if (!(TOKEN_CACHE_TTL_MS > 0)) return null;
  const key = hashToken(token);
  const cached = tokenAuthCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    tokenAuthCache.delete(key);
    return null;
  }
  // O(1) LRU promotion via Map insertion order
  tokenAuthCache.delete(key);
  tokenAuthCache.set(key, cached);
  return cached.user;
};

const setTokenCache = (token: string, user: AuthUser): void => {
  if (!(TOKEN_CACHE_TTL_MS > 0)) return;
  const now = Date.now();
  const jwtExpMs = readJwtExpMs(token);
  const maxExpiry = now + TOKEN_CACHE_TTL_MS;
  const expiresAt = jwtExpMs ? Math.min(maxExpiry, jwtExpMs) : maxExpiry;
  if (expiresAt <= now) return;
  const key = hashToken(token);
  if (!tokenAuthCache.has(key) && tokenAuthCache.size >= TOKEN_CACHE_MAX_ENTRIES) {
    const oldestKey = tokenAuthCache.keys().next().value;
    if (oldestKey !== undefined) tokenAuthCache.delete(oldestKey);
  }
  tokenAuthCache.delete(key);
  tokenAuthCache.set(key, { user, expiresAt });
};

export const invalidateAccessToken = (token?: string | null): void => {
  if (!token || typeof token !== 'string') return;
  tokenAuthCache.delete(hashToken(token));
};

const parseCookies = (header = ''): Record<string, string> => {
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try {
      cookies[decodeURIComponent(key)] = decodeURIComponent(value);
    } catch {
      // Ignore malformed cookie pairs and continue with header authentication.
    }
  }
  return cookies;
};

export const getAccessToken = (req: Request): string | null => {
  const authHeader = req.headers.authorization;
  if (authHeader !== undefined) {
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    return bearerToken || null;
  }
  return parseCookies(req.headers.cookie || '').preploop_access || null;
};

const getRoleFromCache = (userId: string): UserRole | null => {
  const cached = roleCache.get(userId);
  if (!cached) return null;

  if (cached.expiresAt <= Date.now()) {
    roleCache.delete(userId);
    return null;
  }

  // O(1) LRU promotion via Map insertion order
  roleCache.delete(userId);
  roleCache.set(userId, cached);
  return cached.role;
};

const setRoleCache = (userId: string, role: UserRole): void => {
  if (!roleCache.has(userId) && roleCache.size >= ROLE_CACHE_MAX_ENTRIES) {
    const oldestKey = roleCache.keys().next().value;
    if (oldestKey !== undefined) roleCache.delete(oldestKey);
  }

  roleCache.delete(userId);
  roleCache.set(userId, {
    role,
    expiresAt: Date.now() + ROLE_CACHE_TTL_MS,
  });
};

export const invalidateUserRole = (userId: string): void => {
  roleCache.delete(userId);
};

export const DEFAULT_ADMIN_EMAILS: string[] = process.env.ADMIN_EMAILS
  ? process.env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  : [];

export const getAdminEmails = (): Set<string> => {
  return new Set(DEFAULT_ADMIN_EMAILS);
};

export const isAdminEmail = (email?: string | null): boolean => {
  if (!email || typeof email !== 'string') return false;
  return getAdminEmails().has(email.trim().toLowerCase());
};

const resolveUserRole = async (
  userId: string,
  userEmail: string | null = null,
  isEmailConfirmed = false
): Promise<UserRole> => {
  // SECURITY: Only grant admin privileges if the email is confirmed/verified
  if (userEmail && isEmailConfirmed && isAdminEmail(userEmail)) {
    setRoleCache(userId, 'admin');
    return 'admin';
  }

  const cachedRole = getRoleFromCache(userId);
  if (cachedRole) {
    return cachedRole;
  }

  let role: UserRole = 'user';
  try {
    const { data: profile } = await (supabaseAdmin as any)
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .maybeSingle();

    if (profile?.role) {
      role = profile.role as UserRole;
    }
  } catch (_e) {
    // Default to user if profile fetch fails
  }

  if (role !== 'admin' && userEmail && isEmailConfirmed && isAdminEmail(userEmail)) {
    role = 'admin';
  }

  setRoleCache(userId, role);
  return role;
};

const isTokenExpired = (errorMessage?: string): boolean => {
  if (!errorMessage) return false;
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes('token is expired') ||
    lower.includes('expired') ||
    lower.includes('token exp') ||
    lower.includes('exp claim')
  );
};

export const verifySupabaseToken = async (token: string): Promise<AuthUser> => {
  const cachedUser = getTokenFromCache(token);
  if (cachedUser) {
    return cachedUser;
  }
  const { data: { user }, error } = await (supabaseAdmin as any).auth.getUser(token);
  if (error || !user) {
    const errorMsg = error?.message || '';
    if (isTokenExpired(errorMsg)) {
      const err: any = new Error('Token expired');
      err.code = 'TOKEN_EXPIRED';
      err.statusCode = 401;
      throw err;
    }
    const err: any = new Error(error?.message || 'Invalid token');
    err.code = 'INVALID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  const isEmailConfirmed = Boolean(user.email_confirmed_at || (user as any).confirmed_at);
  const role = await resolveUserRole(user.id, user.email, isEmailConfirmed);
  const authUser: AuthUser = {
    id: user.id,
    email: user.email,
    role,
    user_metadata: user.user_metadata || {},
  };
  setTokenCache(token, authUser);
  return authUser;
};

export const authenticateToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  const token = getAccessToken(req);

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  try {
    req.user = await verifySupabaseToken(token);
    next();
  } catch (error: any) {
    if (error?.code === 'TOKEN_EXPIRED') {
      console.warn(`[auth] JWT token expired, instructing client to refresh`);
      return res.status(401).json({
        error: 'Token expired',
        code: 'TOKEN_EXPIRED',
        details: 'Please refresh your token',
      });
    }

    console.warn(`[auth] JWT validation failed:`, error?.message);
    return res.status(401).json({
      error: 'Invalid or expired token',
      code: 'INVALID_TOKEN',
      details: process.env.NODE_ENV === 'development' ? error?.message : 'Authentication failed. Please log in again.',
    });
  }
};

export const requireAdmin = (req: Request, res: Response, next: NextFunction): Response | void => {
  if (!req.user || req.user.role !== 'admin') {
    console.warn(`[auth] 403 Forbidden: Admin access required for user ${req.user?.id} (role: ${req.user?.role}) on ${req.method} ${req.originalUrl}`);
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

export const requireHR = (req: Request, res: Response, next: NextFunction): Response | void => {
  if (!req.user || (req.user.role !== 'hr' && req.user.role !== 'admin')) {
    console.warn(`[auth] 403 Forbidden: HR access required for user ${req.user?.id} (role: ${req.user?.role}) on ${req.method} ${req.originalUrl}`);
    return res.status(403).json({ error: 'HR or Admin access required' });
  }
  next();
};

export const requireEmployerOrAdmin = (req: Request, res: Response, next: NextFunction): Response | void => {
  if (!req.user || (req.user.role !== 'employer' && req.user.role !== 'hr' && req.user.role !== 'admin')) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[auth] 403 Forbidden: Employer or Admin access required for user ${req.user?.id} (role: ${req.user?.role}) on ${req.method} ${req.originalUrl}`);
    }
    return res.status(403).json({ error: 'Employer or Admin access required' });
  }
  next();
};

export const optionalAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const token = getAccessToken(req);

  if (token) {
    try {
      req.user = await verifySupabaseToken(token);
    } catch (error: any) {
      console.warn(`[auth] Optional auth JWT validation failed, continuing anonymously:`, error?.message);
    }
  }
  next();
};

// Backwards-compatible aliases
export const _authenticateToken = authenticateToken;
export const _optionalAuth = optionalAuth;
export const _requireAdmin = requireAdmin;
export const _requireHR = requireHR;
export const _requireEmployerOrAdmin = requireEmployerOrAdmin;

