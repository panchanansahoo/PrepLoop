import express from 'express';
import { supabaseAdmin } from '../../db/supabaseClient.js';
import { setSessionCookies, clearSessionCookies } from './helpers.js';
import { invalidateAccessToken } from '../../middleware/auth.ts';

const router = express.Router();

router.post('/refresh', async (req, res) => {
  const cookieHeader = req.headers.cookie || '';
  const cookieRefreshToken = cookieHeader.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('preploop_refresh='))
    ?.slice('preploop_refresh='.length);
  const { refreshToken = cookieRefreshToken } = req.body || {};

  if (!refreshToken) {
    return res.status(400).json({ error: 'Refresh token is required' });
  }

  try {
    const { data, error } = await supabaseAdmin.auth.refreshSession({
      refresh_token: refreshToken
    });

    if (error) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    setSessionCookies(res, data.session);
    res.json({
      token: data.session.access_token,
      refreshToken: data.session.refresh_token
    });

  } catch (error) {
    console.error('Refresh error:', error);
    res.status(500).json({ error: 'Failed to refresh token' });
  }
});

router.post('/logout', async (req, res) => {
  clearSessionCookies(res);

  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieHeader = req.headers.cookie || '';
  const rawCookieAccess = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('preploop_access='))
    ?.slice('preploop_access='.length);
  let cookieAccessToken = req.cookies?.preploop_access || null;
  if (!cookieAccessToken && rawCookieAccess) {
    try {
      cookieAccessToken = decodeURIComponent(rawCookieAccess);
    } catch {
      cookieAccessToken = null;
    }
  }
  const bodyToken = typeof req.body?.token === 'string' && req.body.token.trim() ? req.body.token.trim() : null;
  const tokensToRevoke = Array.from(new Set([bearerToken, cookieAccessToken, bodyToken].filter(Boolean)));

  for (const token of tokensToRevoke) {
    invalidateAccessToken(token);
    try {
      await supabaseAdmin.auth.admin.signOut(token);
    } catch {
      // Non-fatal if token is already expired or invalid
    }
  }

  res.json({ success: true });
});

export default router;

