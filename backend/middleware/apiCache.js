/**
 * API Cache middleware
 * Minimal, robust implementation providing an L1 in-memory cache for GET requests
 * and delegating longer-term caching to the shared cacheManager.
 */

import { createLogger } from '../utils/structuredLogger.js';
import cacheManager from '../utils/cacheManager.js';
import performanceMonitor from '../utils/performanceMonitor.js';

const logger = createLogger('api-cache');

const DEFAULT_TTL = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_ENTRIES = 1000;

// Simple bounded in-memory maps used as a local L1 cache fallback for this middleware
const cache = new Map();
const cacheTimestamps = new Map();

const apiCacheSweepInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, timestamp] of cacheTimestamps.entries()) {
    if (now - timestamp > DEFAULT_TTL) {
      cache.delete(key);
      cacheTimestamps.delete(key);
    }
  }
}, DEFAULT_TTL);
apiCacheSweepInterval.unref?.();

const isStale = (timestamp, ttl) => (Date.now() - timestamp) > ttl;

function getCacheKey(req) {
  const url = req.originalUrl || req.url;
  return `${req.method}:anon:${url}`;
}

export function apiCacheMiddleware(options = {}) {
  const ttl = options.ttl ?? DEFAULT_TTL;

  return (req, res, next) => {
    try {
      if (req.method !== 'GET') {
        // Automatic cache invalidation on successful mutations (POST, PUT, PATCH, DELETE)
        const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
        if (mutatingMethods.has(req.method)) {
          if (typeof res.on === 'function') {
            res.on('finish', () => {
              if (res.statusCode >= 200 && res.statusCode < 400) {
                const rawUrl = req.originalUrl || req.url || '';
                const basePath = rawUrl.split('?')[0];
                if (basePath) {
                  invalidateCache(basePath);
                }
              }
            });
          }
        }
        return next();
      }
      // This middleware runs before route authentication. Never cache requests
      // carrying credentials because the cache cannot safely identify the user.
      if (req.headers.authorization || req.headers.cookie || req.headers['x-api-key']) return next();

      const key = getCacheKey(req);

      // L1 in-memory hit
      if (cache.has(key)) {
        const timestamp = cacheTimestamps.get(key) || 0;
        if (!isStale(timestamp, ttl)) {
          const entry = cache.get(key);
          // Promote key to most-recently-used position in Map
          cache.delete(key);
          cache.set(key, entry);
          cacheTimestamps.delete(key);
          cacheTimestamps.set(key, timestamp);
          logger.debug('API cache hit (memory)', { key });
          try { performanceMonitor.recordCacheEvent('hit', key); } catch (_e) { /* noop */ }
          res.setHeader('X-Cache', 'HIT');
          return res.status(entry.status || 200).json(entry.body);
        }
        // stale - delete local entry
        cache.delete(key);
        cacheTimestamps.delete(key);
      }

      // Wrap res.json to capture successful responses in L1 memory cache
      const originalJson = res.json.bind(res);
      res.json = (body) => {
        try {
          const cacheControl = String(res.getHeader?.('Cache-Control') || '');
          if (res.statusCode >= 200 && res.statusCode < 300 && !/\b(?:private|no-store|no-cache)\b/i.test(cacheControl)) {
            // Enforce bounded L1 cache size (LRU eviction via Map insertion order)
            if (!cache.has(key) && cache.size >= MAX_CACHE_ENTRIES) {
              const oldestKey = cache.keys().next().value;
              if (oldestKey !== undefined) {
                cache.delete(oldestKey);
                cacheTimestamps.delete(oldestKey);
              }
            }
            cache.delete(key);
            cacheTimestamps.delete(key);
            cache.set(key, { body, status: res.statusCode });
            cacheTimestamps.set(key, Date.now());
            try { performanceMonitor.recordCacheEvent('set', key); } catch (_e) { /* noop */ }
          }
        } catch (e) {
          logger.error('Failed to cache response', { key, err: e.message });
        }

        res.setHeader('X-Cache', 'MISS');
        return originalJson(body);
      };

      return next();
    } catch (err) {
      logger.error('apiCacheMiddleware error', { err: err.message });
      return next();
    }
  };
}

export function invalidateCache(pattern) {
  if (!pattern || typeof pattern !== 'string') return;
  const cleanPattern = pattern.trim().replace(/\/+$/, '');

  // Invalidate local L1 cache entries using path-boundary matching
  for (const key of Array.from(cache.keys())) {
    // Key format is `METHOD:scope:url`
    const colonIdx = key.indexOf(':anon:');
    const url = colonIdx !== -1 ? key.slice(colonIdx + 6) : key;
    const urlPath = url.split('?')[0].replace(/\/+$/, '');

    // Match exact path, path with query params, or direct subpaths (e.g., /api/user/profile/settings)
    // Avoid false substring matches (e.g. /api/user/profile-picture must NOT match /api/user/profile)
    const isExactMatch = urlPath === cleanPattern;
    const isSubPathMatch = urlPath.startsWith(`${cleanPattern}/`);
    const isParamMatch = url.startsWith(`${cleanPattern}?`);

    if (isExactMatch || isSubPathMatch || isParamMatch) {
      cache.delete(key);
      cacheTimestamps.delete(key);
    }
  }

  // L1-only middleware avoids write-only Redis SET/SCAN overhead on anonymous GETs.
}

export function getCacheStats() {
  return {
    local: {
      size: cache.size,
      keys: Array.from(cache.keys()).slice(0, 50)
    },
    shared: (async () => {
      try {
        return await cacheManager.getStats();
      } catch (e) {
        return { error: e.message };
      }
    })()
  };
}
