import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import './config/env.js';
import { closePool } from './config/db.js';
// Comprehensive Improvements
import { apiCacheMiddleware } from './middleware/apiCache.js';
import { enhancedSecurity } from './middleware/securityEnhanced.js';
import collaborationService from './services/collaborationService.ts';
import realtimeInterviewService from './services/realtimeInterviewService.js';

import { disableConsoleLogs } from './utils/productionLogger.js';
import { validateStartupEnv } from './config/startupEnvValidation.js';
import { validateEnvironment } from './config/envValidation.js';
import { corsOptions, isOriginAllowed } from './config/cors.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { sanitizeInput } from './middleware/sanitization.js';
import {
  aiEndpointsLimiter,
  paymentEndpointsLimiter,
  jobsEndpointsLimiter,
  adminEndpointsLimiter,
} from './middleware/apiRateLimiter.js';
import { createLogger } from './utils/structuredLogger.js';
import { setupGracefulShutdown } from './utils/gracefulShutdown.js';
import { createDistributedRateLimitStore } from './config/rateLimitStore.js';
import { initializeRedis, getRedisClient } from './config/redis.ts';
import deferredJobQueue from './services/deferredJobQueue.js';
import cacheManager from './utils/cacheManager.js';
import performanceMonitor from './utils/performanceMonitor.js';

let routesInitialized = false;
let healthCheckHandler = null;
let readinessCheckHandler = null;
let shutdownManager = null;
const voiceHttpLogger = createLogger('voice-http');

// Disable console.log in production
if (process.env.NODE_ENV === 'production') {
  disableConsoleLogs();
}

// Validate environment variables
validateEnvironment();
validateStartupEnv();

const app = express();
app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : 1);

// Keep endpoints available while heavier route initialization completes.
// This lets orchestrators (K8s / Render) check liveness and readiness immediately without 404s.
app.get('/', (_req, res) => {
  res.status(200).json({
    service: 'Preploop backend',
    status: 'running',
    health: '/health',
    live: '/health/live',
    ready: '/health/ready',
  });
});

app.get('/health/live', (_req, res) => {
  res.status(200).json({
    alive: true,
    initializing: !routesInitialized,
    timestamp: new Date().toISOString(),
  });
});

app.get('/health/ready', (req, res, next) => {
  if (!routesInitialized || !readinessCheckHandler) {
    return res.status(503).json({
      ready: false,
      initializing: true,
      timestamp: new Date().toISOString(),
      message: 'Routes are still initializing',
    });
  }
  return readinessCheckHandler(req, res, next);
});

app.get('/health', (req, res, next) => {
  if (!routesInitialized || !healthCheckHandler) {
    return res.status(503).json({
      status: 'degraded',
      initializing: true,
      timestamp: new Date().toISOString(),
      message: 'Routes are still initializing',
    });
  }
  return healthCheckHandler(req, res, next);
});

// Production Prometheus & JSON telemetry metrics endpoint
app.get('/metrics', (req, res) => {
  const metricsKey = process.env.METRICS_API_KEY;
  if (process.env.NODE_ENV === 'production') {
    if (!metricsKey) {
      return res.status(503).json({ error: 'Metrics endpoint disabled: METRICS_API_KEY is not configured' });
    }
    const authHeader = req.get('Authorization') || '';
    const bearerKey = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerKey = bearerKey || (req.get('X-Metrics-Key') || '').trim();
    const expectedBuf = Buffer.from(metricsKey, 'utf8');
    const providedBuf = Buffer.from(headerKey, 'utf8');
    if (
      !headerKey ||
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return res.status(401).json({ error: 'Unauthorized: invalid or missing METRICS_API_KEY' });
    }
  }

  const data = performanceMonitor.getMetrics();
  if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
    return res.status(200).json(data);
  }

  const lines = [
    '# HELP preploop_uptime_seconds Total application uptime in seconds',
    '# TYPE preploop_uptime_seconds gauge',
    `preploop_uptime_seconds ${(data.uptimeMs / 1000).toFixed(2)}`,
    '',
    '# HELP preploop_http_requests_total Total number of HTTP requests tracked',
    '# TYPE preploop_http_requests_total counter',
    `preploop_http_requests_total ${data.requests.total}`,
    '',
    '# HELP preploop_http_errors_total Total number of 5xx errors recorded',
    '# TYPE preploop_http_errors_total counter',
    `preploop_http_errors_total ${data.errors}`,
    '',
    '# HELP preploop_http_slow_requests_total Requests exceeding slow API threshold',
    '# TYPE preploop_http_slow_requests_total counter',
    `preploop_http_slow_requests_total ${data.slowRequests}`,
    '',
    '# HELP preploop_cache_events_total Cache hits and misses',
    '# TYPE preploop_cache_events_total counter',
    `preploop_cache_events_total{event="hit"} ${data.cache.hits}`,
    `preploop_cache_events_total{event="miss"} ${data.cache.misses}`,
    `preploop_cache_events_total{event="set"} ${data.cache.sets}`,
    '',
    '# HELP preploop_system_memory_bytes System memory telemetry',
    '# TYPE preploop_system_memory_bytes gauge',
    `preploop_system_memory_bytes{type="free"} ${data.system.freeMem}`,
    `preploop_system_memory_bytes{type="total"} ${data.system.totalMem}`,
  ];

  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  return res.status(200).send(lines.join('\n') + '\n');
});

async function initializeServer() {
  try {
    console.log('📦 Initializing API Route Registry...');
    const { createApiRouter } = await import('./routes/index.js');
    const { authenticateToken, requireAdmin } = await import('./middleware/auth.ts');
    const { errorHandler } = await import('./middleware/errorHandler.js');
    const { healthCheck, readinessCheck } = await import('./middleware/healthCheck.js');
    const interviewModule = await import('./routes/interview.js');
    const { getInterviewAnalytics, getInterviewRecommendations } = interviewModule;
    const apiRouter = await createApiRouter({
      authenticateToken,
      getInterviewAnalytics,
      getInterviewRecommendations,
    });
    console.log('✅ Routes loaded successfully');

    // Configure rate limiting with multi-instance distributed store (Redis / Upstash / memory fallback)
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: Number.parseInt(process.env.GLOBAL_RATE_LIMIT_MAX || '250', 10),
      message: 'Too many requests from this IP, please try again later.',
      standardHeaders: true,
      legacyHeaders: false,
      store: createDistributedRateLimitStore({ prefix: 'rl:global:', windowMs: 15 * 60 * 1000 }),
    });

    // Stricter rate limit for auth endpoints to prevent brute-force attacks
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: Number.parseInt(process.env.AUTH_RATE_LIMIT_MAX || (process.env.NODE_ENV === 'development' ? '100' : '60'), 10),
      message: 'Too many authentication attempts. Please try again later.',
      standardHeaders: true,
      legacyHeaders: false,
      store: createDistributedRateLimitStore({ prefix: 'rl:auth:', windowMs: 15 * 60 * 1000 }),
    });

    // Middleware setup

    // Advanced security middleware

    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'"],
            imgSrc: ["'self'", 'data:', 'https:'],
            frameAncestors: ["'none'"],
          },
        },
        hsts: {
          maxAge: 31536000,
          includeSubDomains: true,
          preload: true,
        },
      })
    );

    // Enable compression
    app.use(
      compression({
        filter: (req, _res) => {
          if (req.headers['x-no-compression']) {
            return false;
          }
          return compression.filter(req, _res);
        },
        level: 6,
      })
    );

    // CORS with secure configuration
    app.use(cors(corsOptions));
    app.use('/api/payment/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
    app.use(express.json({ limit: '10mb' }));
    app.use(express.urlencoded({ extended: true, limit: '10mb' }));
    app.use(requestIdMiddleware); // Add request ID tracing before rate limiting

    // Advanced security middleware (mounted after body parsers so request bodies are inspected)
    app.use(enhancedSecurity());
    const httpLogger = createLogger('http');
    app.use((req, res, next) => {
      const startedAt = Date.now();
      res.on('finish', () => {
        const durationMs = Date.now() - startedAt;
        const route = req.route?.path || req.path;
        performanceMonitor.recordRequest({
          id: req.requestId,
          path: route,
          method: req.method,
          duration: durationMs,
          status: res.statusCode,
          error: res.statusCode >= 500,
        });
        const logPayload = {
          requestId: req.requestId || res.locals?.requestId || null,
          userId: req.user?.id || null,
          route,
          method: req.method,
          durationMs,
          statusCode: res.statusCode,
        };
        if (res.statusCode >= 500) {
          httpLogger.error('HTTP request failed', logPayload);
        } else if (res.statusCode >= 400) {
          httpLogger.warn('HTTP client error', logPayload);
        } else {
          httpLogger.info('HTTP request completed', logPayload);
        }
      });
      next();
    });

    // Input sanitization (skip for webhooks)
    app.use(sanitizeInput({ skipPaths: ['/payment/webhook', '/api/practice/submit', '/api/dsa', '/api/code-review'] }));

    // Rate limiting
    app.use('/api/auth', authLimiter);
    app.use('/api/ai', aiEndpointsLimiter);
    app.use('/api/ai-features', aiEndpointsLimiter);
    app.use('/api/payment', paymentEndpointsLimiter);
    app.use('/api/jobs', jobsEndpointsLimiter);
    app.use('/api/admin', adminEndpointsLimiter);
    app.use('/api/', limiter);
    app.use('/api', apiCacheMiddleware());

    const enableVoiceDebugLogs =
      process.env.VOICE_DEBUG_LOGS === 'true' || process.env.NODE_ENV === 'development';
    if (enableVoiceDebugLogs) {
      app.use('/api/voice', (req, res, next) => {
        const startedAt = Date.now();
        const requestId =
          req.requestId || res.locals.requestId || req.get('X-Request-ID') || 'unknown';
        let responseCompleted = false;
        voiceHttpLogger.info('Voice request started', {
          requestId,
          method: req.method,
          path: req.originalUrl,
          hasAuthHeader: Boolean(req.headers.authorization),
        });

        req.on('aborted', () => {
          voiceHttpLogger.warn('Voice request aborted by client', {
            requestId,
            method: req.method,
            path: req.originalUrl,
            durationMs: Date.now() - startedAt,
          });
        });

        res.on('finish', () => {
          responseCompleted = true;
          voiceHttpLogger.info('Voice request completed', {
            requestId,
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: Date.now() - startedAt,
            responseContentType: res.getHeader('content-type') || null,
          });
        });

        res.on('close', () => {
          if (responseCompleted) return;
          voiceHttpLogger.warn('Voice request connection closed before finish', {
            requestId,
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: Date.now() - startedAt,
            writableEnded: res.writableEnded,
            responseContentType: res.getHeader('content-type') || null,
          });
        });

        next();
      });
    }

    // Health check handlers attached to early-registered probes
    healthCheckHandler = healthCheck;
    readinessCheckHandler = readinessCheck;

    // OpenAPI & Swagger Documentation endpoints (admin-gated in production)
    const docsAuthGuard = process.env.NODE_ENV === 'production'
      ? [authenticateToken, requireAdmin]
      : [(_req, _res, next) => next()];

    app.get('/api/docs/openapi.json', ...docsAuthGuard, async (_req, res) => {
      try {
        const APIDocGenerator = (await import('./utils/apiDocGenerator.js')).default;
        const generator = new APIDocGenerator();
        const spec = await generator.generate();
        res.json(spec);
      } catch (err) {
        const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message;
        res.status(500).json({ error: 'Failed to generate API docs', message });
      }
    });

    app.get('/api/docs', ...docsAuthGuard, async (_req, res) => {
      try {
        const APIDocGenerator = (await import('./utils/apiDocGenerator.js')).default;
        const generator = new APIDocGenerator();
        const spec = await generator.generate();
        const nonce = crypto.randomBytes(16).toString('base64');
        const safeSpecJson = JSON.stringify(spec).replace(/</g, '\\u003c');
        res.setHeader(
          'Content-Security-Policy',
          `default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'nonce-${nonce}'; style-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'`
        );
        res.setHeader('Content-Type', 'text/html');
        res.send(`<!DOCTYPE html>
<html>
<head>
  <title>PrepLoop API Documentation</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">
  <style>
    body { margin: 0; background-color: #0f172a; }
    .swagger-ui .topbar { display: none; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script nonce="${nonce}">
    SwaggerUIBundle({
      spec: ${safeSpecJson},
      dom_id: '#swagger-ui',
      deepLinking: true,
      presets: [
        SwaggerUIBundle.presets.apis,
        SwaggerUIBundle.SwaggerUIStandalonePreset
      ],
    });
  </script>
</body>
</html>`);
      } catch (err) {
        res.status(500).json({ error: 'Failed to render API documentation', message: err.message });
      }
    });

    // CSRF token endpoint (for cookie-based auth flows)
    const { csrfTokenEndpoint } = await import('./middleware/csrf.js');
    app.get('/api/csrf-token', csrfTokenEndpoint);
    const { csrfProtection } = await import('./middleware/csrf.js');
    app.use('/api', csrfProtection);

    // Register all API routes via standardized Route Registry
    app.use('/api', apiRouter);
    // Catch-all 404 handler for undefined API routes to prevent silent failures
    app.use('/api', (req, res, _next) => {
      console.warn(`[404] API Endpoint Not Found: ${req.method} ${req.originalUrl}`);
      res.status(404).json({ error: 'Endpoint not found' });
    });

    // Error handler middleware
    app.use(errorHandler);

    // Verify AI models in the background so cold-start port binding & /health/ready are not blocked
    void import('./routes/company-interview/helpers.js')
      .then(({ verifyGroqModelsOnStartup, verifyGeminiModelOnStartup }) =>
        Promise.allSettled([
          verifyGroqModelsOnStartup().catch((err) => {
            console.warn('[Server Startup] Groq model pre-flight check bypassed:', err.message);
          }),
          verifyGeminiModelOnStartup().catch((err) => {
            console.warn('[Server Startup] Gemini model pre-flight check bypassed:', err.message);
          }),
        ])
      )
      .catch((err) => {
        console.warn('[Server Startup] AI model pre-flight import skipped:', err.message);
      });
  } catch (error) {
    console.error('❌ Failed to initialize server:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

const DEFAULT_PORT = Number(process.env.PORT || 5000);
const MAX_PORT_RETRIES = 10;

function startServer(port, attempt = 0) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      console.log(`🚀 Server running on http://localhost:${port}`);
      console.log(`📚 API documentation available at http://localhost:${port}/api`);
      resolve(server);
    });

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        // In production, fail immediately - don't retry ports
        if (process.env.NODE_ENV === 'production') {
          console.error(
            `❌ Port ${port} is already in use (production mode). ` +
              'Exiting immediately - do not attempt port retry in production.'
          );
          return reject(error);
        }

        // In development, retry with next port
        if (attempt < MAX_PORT_RETRIES) {
          const nextPort = port + 1;
          console.warn(`Port ${port} is already in use. Retrying on ${nextPort}...`);
          return resolve(startServer(nextPort, attempt + 1));
        }

        console.error(
          `❌ Port ${port} is already in use and max retries (${MAX_PORT_RETRIES}) exceeded.`
        );
        return reject(error);
      }

      console.error('❌ Server error:', error.message);
      return reject(error);
    });
  });
}

// Register process error handlers BEFORE server startup
// Inspired by concurrently v9's graceful shutdown patterns
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Promise Rejection:', {
    reason: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
    promise: promise.toString().slice(0, 100),
  });
  // Log but don't exit immediately - some rejections may be recoverable
  // Exit with code 1 only if it's a critical error
  if (process.env.NODE_ENV === 'production') {
    console.error('🚨 Unhandled rejection in production - triggering graceful shutdown drain');
    if (shutdownManager) {
      shutdownManager.shutdown();
    } else {
      process.exit(1);
    }
  }
});

process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', {
    message: error.message,
    stack: error.stack,
    name: error.name,
  });
  console.error('🚨 Fatal error - server cannot continue safely. Exiting.');
  process.exit(1);
});

// Graceful shutdown will be registered after server starts

async function startApp() {
  try {
    // ── Connect Redis for multi-instance distributed rate limiting and caching ──
    await initializeRedis().catch((err) => {
      console.warn('[startup] Redis initialization warning (falling back to memory):', err.message);
    });

    // ── Eager model preload (fire-and-forget, non-blocking) ──
    cacheManager.connect().catch((err) => {
      console.warn('[startup] Cache manager initialization failed (non-fatal):', err.message);
    });

    // ── Await complete route, middleware, and security initialization BEFORE starting HTTP listener ──
    // Eliminates the startup race condition where early incoming traffic hits unmounted middleware
    await initializeServer();
    routesInitialized = true;
    console.log('✅ Route registry and security middleware fully initialized');

    // ── Start HTTP listener after middleware is completely mounted ──
    const server = await startServer(DEFAULT_PORT);

    // Initialize collaboration & realtime interview WebSocket services via single upgrade router
    collaborationService.initialize(server, { noServer: true });
    try {
      realtimeInterviewService.initialize(server, { noServer: true });
      console.log('✅ Realtime interview service initialized');
    } catch (realtimeErr) {
      console.warn('Realtime interview service initialization warning:', realtimeErr.message);
    }

    server.on('upgrade', (request, socket, head) => {
      try {
        const origin = request.headers.origin;
        if (origin && !isOriginAllowed(origin)) {
          socket.write('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nOrigin not allowed');
          socket.destroy();
          return;
        }
        const pathname = new URL(request.url || '', 'http://localhost').pathname;
        if (pathname === '/ws/collaborate') {
          collaborationService.handleUpgrade(request, socket, head);
        } else if (pathname === '/ws/interview') {
          realtimeInterviewService.handleUpgrade(request, socket, head);
        } else {
          socket.destroy();
        }
      } catch {
        socket.destroy();
      }
    });
    console.log('✅ Collaboration service initialized');

    // Setup graceful shutdown with full resource cleanup wired
    shutdownManager = setupGracefulShutdown(server, {
      shutdownTimeout: Number(process.env.SHUTDOWN_TIMEOUT || 30000), // 30 seconds
      forceExitTimeout: Number(process.env.FORCE_EXIT_TIMEOUT || 5000), // 5 seconds
      resources: {
        get redisClient() {
          return getRedisClient();
        },
        closePool,
        deferredJobQueue,
        realtimeInterviewService,
        collaborationService,
      },
    });

    console.log('✅ Graceful shutdown handlers registered with resource cleanup');

    // Skip local Kokoro-82M ONNX preload on low-RAM hosts (e.g. Render Free 512MB) to avoid OOM crashes.
    // Enable explicitly via ENABLE_KOKORO_PRELOAD=true or TTS_PROVIDER_ORDER=kokoro,...
    const ttsOrder = String(process.env.TTS_PROVIDER_ORDER || '').toLowerCase();
    const shouldPreloadKokoro =
      process.env.ENABLE_KOKORO_PRELOAD === 'true' ||
      (process.env.ENABLE_KOKORO_PRELOAD !== 'false' && ttsOrder.startsWith('kokoro'));
    if (shouldPreloadKokoro) {
      import('./services/voiceService.js')
        .then((mod) => mod.default.preloadKokoroTTS())
        .catch((err) =>
          console.warn('[startup] Kokoro preload import failed (non-fatal):', err.message)
        );
    } else {
      console.log('ℹ️ Kokoro preload skipped (set ENABLE_KOKORO_PRELOAD=true on high-RAM hosts)');
    }

    return server;
  } catch (error) {
    console.error('❌ Failed to start application:', error.message);
    process.exit(1);
  }
}

startApp();

export default app;
