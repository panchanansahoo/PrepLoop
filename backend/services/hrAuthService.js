import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { supabaseAdmin } from '../db/supabaseClient.js';

export const MAX_HR_FULL_NAME_LENGTH = 100;
export const MAX_HR_COMPANY_LENGTH = 150;
export const MAX_HR_DESIGNATION_LENGTH = 100;

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is required');
  }
  return secret;
};

const MAX_REVOKED_TOKENS = 10000;
const DEFAULT_REVOKED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class HrAuthService {
  constructor(dbPool = pool) {
    this.pool = dbPool;
    this.revokedTokens = new Map();
  }

  _pruneRevokedTokens(now = Date.now()) {
    for (const [key, expiresAt] of this.revokedTokens) {
      if (expiresAt <= now) {
        this.revokedTokens.delete(key);
      }
    }
    while (this.revokedTokens.size >= MAX_REVOKED_TOKENS) {
      const oldestKey = this.revokedTokens.keys().next().value;
      if (!oldestKey) break;
      this.revokedTokens.delete(oldestKey);
    }
  }

  revokeToken(tokenOrJti) {
    if (!tokenOrJti) return false;
    const now = Date.now();
    this._pruneRevokedTokens(now);
    let expiresAt = now + DEFAULT_REVOKED_TTL_MS;
    if (typeof tokenOrJti === 'string' && tokenOrJti.includes('.')) {
      try {
        const decoded = jwt.decode(tokenOrJti);
        if (decoded?.exp && Number.isFinite(decoded.exp)) {
          expiresAt = decoded.exp * 1000;
        }
      } catch {
        /* use default TTL */
      }
    }
    if (expiresAt <= now) return true;
    this.revokedTokens.set(tokenOrJti, expiresAt);
    return true;
  }

  isRevoked(tokenOrJti) {
    if (!tokenOrJti) return false;
    const expiresAt = this.revokedTokens.get(tokenOrJti);
    if (!expiresAt) return false;
    if (expiresAt <= Date.now()) {
      this.revokedTokens.delete(tokenOrJti);
      return false;
    }
    return true;
  }

  clearRevocations() {
    this.revokedTokens.clear();
  }

  toPublicUser(user) {
    return {
      id: user.id,
      fullName: user.full_name || user.fullName,
      email: user.email,
      role: user.role || 'hr',
      ...(user.company ? { company: user.company } : {}),
      ...(user.designation ? { designation: user.designation } : {}),
      ...(user.experience_years !== undefined || user.experience !== undefined
        ? { experience: user.experience_years ?? user.experience }
        : {}),
    };
  }

  issueToken(user, expiresIn = '7d') {
    const payload = {
      userId: user.id,
      email: user.email,
      role: user.role === 'admin' ? 'admin' : 'hr',
      ...(user.fullName !== undefined ? { fullName: user.fullName } : {}),
      jti: user.jti || crypto.randomBytes(16).toString('hex'),
    };
    return jwt.sign(payload, getJwtSecret(), { algorithm: 'HS256', expiresIn });
  }

  verifyToken(token) {
    if (!token) {
      const err = new Error('Token is required');
      err.statusCode = 401;
      err.code = 'ACCESS_TOKEN_REQUIRED';
      throw err;
    }

    try {
      const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
      if (!decoded || !decoded.userId || (decoded.role !== 'hr' && decoded.role !== 'admin')) {
        const err = new Error('Invalid HR token payload');
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }
      if (this.isRevoked(token) || (decoded.jti && this.isRevoked(decoded.jti))) {
        const err = new Error('Token has been revoked');
        err.statusCode = 401;
        err.code = 'REVOKED_TOKEN';
        throw err;
      }
      return {
        id: decoded.userId,
        email: decoded.email,
        role: decoded.role,
        fullName: decoded.fullName,
      };
    } catch (err) {
      if (err.statusCode) {
        throw err;
      }
      if (err.name === 'TokenExpiredError') {
        const error = new Error('Token expired');
        error.name = 'TokenExpiredError';
        error.statusCode = 401;
        error.code = 'TOKEN_EXPIRED';
        throw error;
      }
      const error = new Error(err.message || 'Invalid token');
      error.statusCode = 401;
      error.code = 'INVALID_TOKEN';
      throw error;
    }
  }

  async register({ fullName, email, password, company, designation, experience, inviteCode }) {
    if (!fullName || !email || !password) {
      const err = new Error('Full name, email, and password are required');
      err.statusCode = 400;
      throw err;
    }

    const trimmedFullName = String(fullName).trim();
    if (trimmedFullName.length > MAX_HR_FULL_NAME_LENGTH) {
      const err = new Error(`Full name must not exceed ${MAX_HR_FULL_NAME_LENGTH} characters`);
      err.statusCode = 400;
      throw err;
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    if (trimmedEmail.length > 255) {
      const err = new Error('Email must not exceed 255 characters');
      err.statusCode = 400;
      throw err;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const err = new Error('Invalid email format');
      err.statusCode = 400;
      throw err;
    }

    if (password.length < 8) {
      const err = new Error('Password must be at least 8 characters long');
      err.statusCode = 400;
      throw err;
    }

    if (password.length > 128) {
      const err = new Error('Password must not exceed 128 characters');
      err.statusCode = 400;
      throw err;
    }

    const trimmedCompany = company ? String(company).trim() : null;
    if (trimmedCompany && trimmedCompany.length > MAX_HR_COMPANY_LENGTH) {
      const err = new Error(`Company name must not exceed ${MAX_HR_COMPANY_LENGTH} characters`);
      err.statusCode = 400;
      throw err;
    }

    const trimmedDesignation = designation ? String(designation).trim() : null;
    if (trimmedDesignation && trimmedDesignation.length > MAX_HR_DESIGNATION_LENGTH) {
      const err = new Error(`Designation must not exceed ${MAX_HR_DESIGNATION_LENGTH} characters`);
      err.statusCode = 400;
      throw err;
    }

    // Check if HR email already exists
    const existing = await this.pool.query('SELECT id FROM users WHERE email = $1', [trimmedEmail]);
    if (existing.rows && existing.rows.length > 0) {
      const err = new Error('Email already registered');
      err.statusCode = 409;
      err.code = 'CONFLICT';
      throw err;
    }

    // SECURITY: Enforce HR invite secret or administrator approval gate to prevent privilege escalation
    const configuredSecret = process.env.HR_INVITE_SECRET;
    let assignedRole = 'hr';
    let isPending = false;

    if (configuredSecret) {
      if (inviteCode && inviteCode === configuredSecret) {
        assignedRole = 'hr';
      } else {
        assignedRole = 'hr_pending';
        isPending = true;
      }
    } else if (process.env.NODE_ENV === 'production' || process.env.HR_REQUIRE_APPROVAL === 'true') {
      assignedRole = 'hr_pending';
      isPending = true;
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = await this.pool.query(
      `INSERT INTO users (full_name, email, password, role, company, designation, experience_years, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       RETURNING id, full_name, email, role, company, designation, experience_years`,
      [
        trimmedFullName,
        trimmedEmail,
        hashedPassword,
        assignedRole,
        trimmedCompany,
        trimmedDesignation,
        experience ? Number(experience) : null,
      ]
    );

    const user = result.rows[0];

    // Optional Supabase profile synchronization (only elevate to 'hr' if fully verified)
    try {
      if (supabaseAdmin?.from) {
        await supabaseAdmin
          .from('profiles')
          .upsert({
            id: user.id,
            email: user.email,
            full_name: user.full_name,
            role: isPending ? 'user' : 'hr',
            updated_at: new Date().toISOString(),
          })
          .catch(() => {});
      }
    } catch (_sbErr) {
      // Non-blocking sync
    }

    if (isPending) {
      return {
        pendingApproval: true,
        message: 'HR account registered. Awaiting administrator approval before HR access is activated.',
        user: this.toPublicUser(user),
      };
    }

    const token = this.issueToken({ ...user, fullName: user.full_name });
    return {
      token,
      user: this.toPublicUser(user),
    };
  }

  async login(email, password) {
    if (!email || !password) {
      const err = new Error('Email and password are required');
      err.statusCode = 400;
      throw err;
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const result = await this.pool.query(
      `SELECT id, full_name, email, password, role, company, designation, experience_years
       FROM users
       WHERE email = $1 AND role IN ('hr', 'admin', 'hr_pending')`,
      [trimmedEmail]
    );

    if (!result.rows || result.rows.length === 0) {
      const err = new Error('Invalid HR credentials');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const user = result.rows[0];
    if (user.role === 'hr_pending') {
      const err = new Error('Your HR account is pending administrator approval.');
      err.statusCode = 403;
      err.code = 'HR_PENDING_APPROVAL';
      throw err;
    }
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      const err = new Error('Invalid HR credentials');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const token = this.issueToken({ ...user, fullName: user.full_name });
    return {
      token,
      user: this.toPublicUser(user),
    };
  }
}

export const hrAuthService = new HrAuthService();
export const registerHR = (payload) => hrAuthService.register(payload);
export const loginHR = (email, password) => hrAuthService.login(email, password);
export const verifyHRToken = (token) => hrAuthService.verifyToken(token);
export const revokeHRToken = (tokenOrJti) => hrAuthService.revokeToken(tokenOrJti);
export const isHRTokenRevoked = (tokenOrJti) => hrAuthService.isRevoked(tokenOrJti);
export default hrAuthService;
