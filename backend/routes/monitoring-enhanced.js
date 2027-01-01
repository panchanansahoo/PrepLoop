import express from 'express';
import { getPoolStats } from '../config/db.js';
import { getCacheStats } from '../middleware/apiCache.js';
import { getSecurityStats } from '../middleware/securityEnhanced.js';
import cacheManager from '../utils/cacheManager.js';
import { breakers } from '../utils/circuitBreaker.js';
import { createLogger } from '../utils/structuredLogger.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.ts';
import performanceMonitor from '../utils/performanceMonitor.js';

const router = express.Router();
const logger = createLogger('monitoring');

// Derive alert summary directly from the active performanceMonitor
const getAlertSummary = (runtime) => {
  const total = runtime?.requests?.total || 0;
  const errorRate = total > 0 ? (runtime.errors || 0) / total : 0;
  const avgResponseMs = runtime?.requests?.avgResponseMs || 0;
  const alerts = [];
  const errorRateThreshold = Number(process.env.MONITORING_ERROR_RATE_THRESHOLD || 0.05);
  const p95Threshold = Number(process.env.MONITORING_P95_MS_THRESHOLD || 2000);

  if (errorRate >= errorRateThreshold) {
    alerts.push({ code: 'HIGH_ERROR_RATE', severity: 'critical', value: errorRate, threshold: errorRateThreshold });
  }
  if (avgResponseMs >= p95Threshold) {
    alerts.push({ code: 'HIGH_AVG_LATENCY', severity: 'warning', value: avgResponseMs, threshold: p95Threshold });
  }

  return {
    status: alerts.some((alert) => alert.severity === 'critical') ? 'critical' : alerts.length ? 'warning' : 'healthy',
    errorRate,
    avgResponseTimeMs: avgResponseMs,
    alerts,
  };
};

// GET /api/monitoring/health - Comprehensive health check (admin-only)
router.get('/health', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const health = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV,
      version: process.env.npm_package_version || '1.0.0',
      checks: {},
    };

    // Database health
    try {
      const dbStats = getPoolStats();
      health.checks.database = {
        status: dbStats ? 'healthy' : 'unavailable',
        stats: dbStats,
      };
    } catch (err) {
      health.checks.database = { status: 'unhealthy', error: err.message };
      health.status = 'degraded';
    }

    // Cache health
    try {
      const cacheStats = await cacheManager.getStats();
      health.checks.cache = {
        status: 'healthy',
        stats: cacheStats,
      };
    } catch (err) {
      health.checks.cache = { status: 'unhealthy', error: err.message };
      health.status = 'degraded';
    }

    // Memory health
    const memUsage = process.memoryUsage();
    const memHealthy = memUsage.heapUsed / memUsage.heapTotal < 0.9;
    health.checks.memory = {
      status: memHealthy ? 'healthy' : 'warning',
      heapUsed: `${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`,
      heapTotal: `${Math.round(memUsage.heapTotal / 1024 / 1024)}MB`,
      rss: `${Math.round(memUsage.rss / 1024 / 1024)}MB`,
      external: `${Math.round(memUsage.external / 1024 / 1024)}MB`,
    };

    if (!memHealthy) health.status = 'degraded';

    // Circuit breaker health
    const breakerStatus = {};
    for (const [name, breaker] of Object.entries(breakers)) {
      const stats = breaker.getStatus();
      breakerStatus[name] = {
        state: stats.state,
        failureCount: stats.failureCount,
        successCount: stats.successCount,
      };
      if (stats.state === 'OPEN') health.status = 'degraded';
    }
    health.checks.circuitBreakers = {
      status: Object.values(breakerStatus).some(b => b.state === 'OPEN') ? 'degraded' : 'healthy',
      services: breakerStatus,
    };

    res.json(health);
  } catch (error) {
    logger.error('Health check failed', { error: error.message });
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// GET /api/monitoring/metrics - Performance metrics
router.get('/metrics', authenticateToken, requireAdmin, (req, res) => {
  try {
    const runtime = performanceMonitor.getMetrics();
    const total = runtime?.requests?.total || 0;
    const errors = runtime?.errors || 0;
    const success = Math.max(0, total - errors);

    res.json({
      requests: {
        total,
        success,
        errors,
        successRate: total > 0 ? ((success / total) * 100).toFixed(2) + '%' : '0%',
      },
      performance: {
        avgResponseTime: `${Math.round(runtime?.requests?.avgResponseMs || 0)}ms`,
        slowRequests: runtime?.slowRequests || 0,
      },
      errors: {
        total: errors,
      },
      runtime,
      alerts: getAlertSummary(runtime),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('Metrics retrieval failed', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve metrics' });
  }
});

// GET /api/monitoring/security - Security statistics
router.get('/security', authenticateToken, requireAdmin, (req, res) => {
  try {
    const securityStats = getSecurityStats();
    res.json({
      ...securityStats,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('Security stats retrieval failed', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve security stats' });
  }
});

// GET /api/monitoring/cache - Cache statistics
router.get('/cache', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const apiCacheStats = await getCacheStats();
    res.json({
      apiCache: apiCacheStats,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('Cache stats retrieval failed', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve cache stats' });
  }
});

// POST /api/monitoring/reset - Reset metrics (admin only)
router.post('/reset', authenticateToken, requireAdmin, (req, res) => {
  performanceMonitor.reset();
  logger.info('Metrics reset');
  res.json({ message: 'Metrics reset successfully' });
});

// GET /api/monitoring/circuit-breakers - Circuit breaker details
router.get('/circuit-breakers', authenticateToken, requireAdmin, (req, res) => {
  try {
    const result = {};
    for (const [name, breaker] of Object.entries(breakers)) {
      result[name] = breaker.getStatus();
    }
    res.json({ circuitBreakers: result, timestamp: new Date().toISOString() });
  } catch (error) {
    logger.error('Circuit breaker stats failed', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve circuit breaker stats' });
  }
});

export default router;
