/**
 * Graceful Shutdown Handler
 * 
 * Implements timeout-based graceful shutdown following concurrently v9 patterns:
 * 1. SIGTERM/SIGINT triggers shutdown sequence
 * 2. Provides AbortSignal for in-flight operations to respect shutdown
 * 3. Waits for in-flight requests to complete (configurable timeout)
 * 4. Closes database pools and resource handles
 * 5. Force-exit if graceful shutdown times out
 * 
 * Usage:
 *   import { setupGracefulShutdown } from './utils/gracefulShutdown.js';
 *   const abortController = setupGracefulShutdown(server, db);
 *   // In long-running operations, check abortController.signal.aborted
 */

import { createLogger } from './structuredLogger.js';

const logger = createLogger('graceful-shutdown');

class GracefulShutdownManager {
  constructor(server, options = {}) {
    this.server = server;
    this.shutdownTimeout = options.shutdownTimeout || 30000; // 30 seconds default
    this.forceExitTimeout = options.forceExitTimeout || 5000; // 5 seconds after graceful timeout
    this.resources = options.resources || {};
    this.cleanupHandlers = [];
    this.abortController = new AbortController();
    this.isShuttingDown = false;
    this.inflightRequests = new Map();
    this.shutdownStartTime = null;

    // Track in-flight requests
    this.setupRequestTracking();
    
    // Register signal handlers
    this.setupSignalHandlers();
  }

  /**
   * Register a custom cleanup handler to run during graceful shutdown
   */
  registerCleanupHandler(fn) {
    if (typeof fn === 'function') {
      this.cleanupHandlers.push(fn);
    }
  }

  /**
   * Track in-flight HTTP requests
   * Allows us to wait for them to complete during shutdown
   */
  setupRequestTracking() {
    this.server.on('request', (req, res) => {
      const requestToken = Symbol(`${req.method} ${req.url}`);
      this.inflightRequests.set(requestToken, `${req.method} ${req.url}`);

      res.on('finish', () => {
        this.inflightRequests.delete(requestToken);
      });

      res.on('close', () => {
        this.inflightRequests.delete(requestToken);
      });
    });
  }

  /**
   * Register SIGTERM/SIGINT handlers
   */
  setupSignalHandlers() {
    const handleShutdownSignal = (signal) => {
      if (this.isShuttingDown) {
        logger.warn(`Received ${signal} while already shutting down, force exiting`);
        process.exit(1);
      }

      logger.info(`Received ${signal}, initiating graceful shutdown`);
      this.shutdown();
    };

    process.on('SIGTERM', () => handleShutdownSignal('SIGTERM'));
    process.on('SIGINT', () => handleShutdownSignal('SIGINT'));
  }

  /**
   * Execute graceful shutdown sequence
   */
  async shutdown() {
    if (this.isShuttingDown) {
      return;
    }

    this.isShuttingDown = true;
    this.shutdownStartTime = Date.now();

    logger.info('Starting graceful shutdown sequence', {
      inflightRequests: this.inflightRequests.size,
      shutdownTimeoutMs: this.shutdownTimeout,
    });

    // Guarantee eventual process termination even if connections or cleanup hang
    const totalBudgetMs = this.shutdownTimeout + this.forceExitTimeout;
    const hardExitTimer = setTimeout(() => {
      logger.error('Forcing process exit after shutdown deadline exceeded', { totalBudgetMs });
      process.exit(1);
    }, totalBudgetMs);
    if (typeof hardExitTimer.unref === 'function') {
      hardExitTimer.unref();
    }

    try {
      // 1. Signal all operations to stop accepting new work
      this.abortController.abort();

      // 2. Stop accepting new HTTP connections without waiting for active sockets yet
      const serverClosedPromise = this.stopAcceptingConnections();

      // 3. Close WebSocket servers & idle keep-alive sockets so server.close() cannot deadlock
      await this.closeWebSocketServices();
      if (typeof this.server.closeIdleConnections === 'function') {
        this.server.closeIdleConnections();
      }

      // 4. Wait for in-flight HTTP requests to complete (with timeout)
      await this.waitForInflightRequests();

      if (typeof this.server.closeAllConnections === 'function') {
        this.server.closeAllConnections();
      }

      // Wait briefly for server.close callback after draining connections
      await Promise.race([
        serverClosedPromise,
        new Promise((resolve) => setTimeout(resolve, this.forceExitTimeout)),
      ]);

      // 5. Close database pools and remaining resources after HTTP requests have drained
      await this.closeResources();

      clearTimeout(hardExitTimer);
      logger.info('Graceful shutdown completed', {
        durationMs: Date.now() - this.shutdownStartTime,
      });

      process.exit(0);
    } catch (err) {
      clearTimeout(hardExitTimer);
      logger.error('Error during graceful shutdown', {
        error: err.message,
        stack: err.stack,
        durationMs: Date.now() - this.shutdownStartTime,
      });

      // Force exit after timeout
      this.scheduleForceExit();
    }
  }

  /**
   * Close WebSocket servers early so upgraded connections do not block server.close()
   */
  async closeWebSocketServices(resources = {}) {
    const hasCustomResources = resources && Object.keys(resources).length > 0;
    if (!hasCustomResources && this._wsServicesClosed) {
      return;
    }
    if (!hasCustomResources) {
      this._wsServicesClosed = true;
    }
    const mergedResources = { ...this.resources, ...resources };
    if (mergedResources.realtimeInterviewService?.close) {
      try {
        logger.debug('Closing realtime interview WebSocket service');
        await mergedResources.realtimeInterviewService.close();
      } catch (wsErr) {
        logger.warn('Error closing realtime interview service', { error: wsErr?.message });
      }
    }

    if (mergedResources.collaborationService?.close) {
      try {
        logger.debug('Closing collaboration WebSocket service');
        await mergedResources.collaborationService.close();
      } catch (collabErr) {
        logger.warn('Error closing collaboration service', { error: collabErr?.message });
      }
    }
  }

  /**
   * Stop accepting new HTTP connections
   */
  stopAcceptingConnections() {
    return new Promise((resolve) => {
      logger.info('Stopping HTTP server from accepting new connections');
      this.server.close(() => {
        logger.info('HTTP server closed');
        resolve();
      });
    });
  }

  /**
   * Wait for all in-flight requests to complete
   * Force exit after timeout
   */
  async waitForInflightRequests() {
    const startTime = Date.now();

    while (this.inflightRequests.size > 0) {
      const elapsedMs = Date.now() - startTime;

      if (elapsedMs > this.shutdownTimeout) {
        logger.warn('Graceful shutdown timeout exceeded', {
          remainingRequests: this.inflightRequests.size,
          timeoutMs: this.shutdownTimeout,
          requests: Array.from(this.inflightRequests.values()),
        });
        break;
      }

      logger.debug('Waiting for in-flight requests', {
        count: this.inflightRequests.size,
        elapsedMs,
        requests: Array.from(this.inflightRequests.values()).slice(0, 5), // Log first 5
      });

      // Wait 1 second before checking again
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    logger.info('All in-flight requests completed', {
      remainingRequests: this.inflightRequests.size,
      durationMs: Date.now() - startTime,
    });
  }

  /**
   * Close database pools, WebSocket servers, queues, and other resources
   * @param {object} resources - Optional resource handles to close
   */
  async closeResources(resources = {}) {
    logger.info('Closing database pools, WebSocket servers, and resources');
    const mergedResources = { ...this.resources, ...resources };

    try {
      // 1. Run all registered custom cleanup handlers
      for (const handler of this.cleanupHandlers) {
        try {
          await handler();
        } catch (handlerErr) {
          logger.warn('Error in registered cleanup handler', { error: handlerErr?.message });
        }
      }

      // 2. Ensure WebSocket services are closed (idempotent if already closed)
      await this.closeWebSocketServices(resources);

      // 3. Stop background workers and queue intervals
      if (mergedResources.deferredJobQueue?.destroy) {
        try {
          logger.debug('Destroying deferred job queue worker interval');
          mergedResources.deferredJobQueue.destroy();
        } catch (queueErr) {
          logger.warn('Error destroying deferred job queue', { error: queueErr?.message });
        }
      }

      // 4. Close PostgreSQL pool if available
      if (typeof mergedResources.closePool === 'function') {
        try {
          logger.debug('Closing PostgreSQL pool');
          await mergedResources.closePool();
        } catch (poolErr) {
          logger.warn('Error closing PostgreSQL pool', { error: poolErr?.message });
        }
      } else if (typeof mergedResources.db?.closePool === 'function') {
        try {
          logger.debug('Closing PostgreSQL pool');
          await mergedResources.db.closePool();
        } catch (poolErr) {
          logger.warn('Error closing PostgreSQL pool', { error: poolErr?.message });
        }
      }

      // 4. Close Supabase connection if available
      if (mergedResources.supabaseClient) {
        logger.debug('Closing Supabase client');
        // Supabase JS client doesn't have explicit close, but we clear references
        mergedResources.supabaseClient = null;
      }

      // 5. Close Redis cache if available
      if (mergedResources.redisClient?.quit) {
        logger.debug('Closing Redis client');
        await mergedResources.redisClient.quit();
      }

      logger.info('All resources closed successfully');
    } catch (err) {
      logger.warn('Error closing resources', {
        error: err.message,
      });
      throw err;
    }
  }

  /**
   * Schedule force exit if graceful shutdown doesn't complete
   */
  scheduleForceExit() {
    logger.warn('Scheduling force exit due to shutdown errors', {
      forceExitMs: this.forceExitTimeout,
    });

    setTimeout(() => {
      logger.error('Forcing process exit after graceful shutdown timeout');
      process.exit(1);
    }, this.forceExitTimeout);
  }

  /**
   * Get the AbortSignal for use in long-running operations
   * Operations should check signal.aborted and stop work
   */
  getAbortSignal() {
    return this.abortController.signal;
  }

  /**
   * Get shutdown status info
   */
  getShutdownStatus() {
    return {
      isShuttingDown: this.isShuttingDown,
      inflightRequests: this.inflightRequests.size,
      elapsedMs: this.isShuttingDown ? Date.now() - this.shutdownStartTime : 0,
    };
  }
}

/**
 * Setup and return graceful shutdown manager
 * @param {object} server - Express server instance
 * @param {object} options - Configuration options
 * @returns {GracefulShutdownManager} Manager with abort signal
 */
export function setupGracefulShutdown(server, options = {}) {
  const manager = new GracefulShutdownManager(server, options);
  return manager;
}

export default GracefulShutdownManager;
