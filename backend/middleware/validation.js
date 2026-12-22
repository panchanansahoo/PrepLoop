import { z } from 'zod';
import { createLogger } from '../utils/structuredLogger.js';

const logger = createLogger('Validation-Middleware');

function formatZodIssues(issues = []) {
  return issues
    .map((issue) => (issue.path?.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

function runZodValidation(schema, data) {
  if (!schema || typeof schema.safeParse !== 'function') {
    throw new TypeError('Validation middleware expects a Zod schema with safeParse()');
  }
  return schema.safeParse(data);
}

/**
 * Universal Request Validation Middleware (Zod)
 * Supports Zod schemas for body, query, and params.
 *
 * @example
 * router.post('/login', validateRequest({ body: loginSchema }), handler);
 */
export const validateRequest = ({ body, query, params }) => {
  return (req, res, next) => {
    const validateTarget = (targetName, schema, data) => {
      if (!schema || data === undefined || data === null) return null;

      const result = runZodValidation(schema, data);
      if (!result.success) {
        const issues = result.error.issues || [];
        return {
          target: targetName,
          message: formatZodIssues(issues),
          details: issues,
        };
      }
      req[targetName] = result.data;
      return null;
    };

    const errors = [];
    if (body) {
      const err = validateTarget('body', body, req.body);
      if (err) errors.push(err);
    }
    if (query) {
      const err = validateTarget('query', query, req.query);
      if (err) errors.push(err);
    }
    if (params) {
      const err = validateTarget('params', params, req.params);
      if (err) errors.push(err);
    }

    if (errors.length > 0) {
      const combinedMessage = errors.map((e) => e.message).join('; ');
      logger.info('Request validation failed', {
        path: req.originalUrl,
        method: req.method,
        errors,
      });

      return res.status(400).json({
        success: false,
        error: combinedMessage,
        message: combinedMessage,
        code: 'VALIDATION_ERROR',
        details: errors,
      });
    }

    next();
  };
};

/**
 * Middleware to validate request body against a Zod schema
 */
export const validateRequestBody = (schema) => {
  return (req, res, next) => {
    const result = runZodValidation(schema, req.body);

    if (!result.success) {
      const issues = result.error.issues || [];
      const errorMessages = formatZodIssues(issues);

      logger.info('Request body validation failed', {
        url: req.url,
        method: req.method,
        userId: req.user?.id,
        errors: issues,
      });

      return res.status(400).json({
        success: false,
        error: `Invalid request: ${errorMessages}`,
        message: `Invalid request: ${errorMessages}`,
        code: 'VALIDATION_ERROR',
        errors: issues,
      });
    }

    req.body = result.data;
    next();
  };
};

/**
 * Middleware to validate query parameters against a Zod schema
 */
export const validateQueryParams = (schema) => {
  return (req, res, next) => {
    const result = runZodValidation(schema, req.query);

    if (!result.success) {
      const issues = result.error.issues || [];
      const errorMessages = formatZodIssues(issues);

      logger.info('Query parameter validation failed', {
        url: req.url,
        method: req.method,
        userId: req.user?.id,
        errors: issues,
      });

      return res.status(400).json({
        success: false,
        error: `Invalid query parameters: ${errorMessages}`,
        message: `Invalid query parameters: ${errorMessages}`,
        code: 'VALIDATION_ERROR',
        errors: issues,
      });
    }

    req.query = result.data;
    next();
  };
};

/**
 * Middleware to validate URL parameters against a Zod schema
 */
export const validateUrlParams = (schema) => {
  return (req, res, next) => {
    const result = runZodValidation(schema, req.params);

    if (!result.success) {
      const issues = result.error.issues || [];
      const errorMessages = formatZodIssues(issues);

      logger.info('URL parameter validation failed', {
        url: req.url,
        method: req.method,
        userId: req.user?.id,
        errors: issues,
      });

      return res.status(400).json({
        success: false,
        error: `Invalid URL parameters: ${errorMessages}`,
        message: `Invalid URL parameters: ${errorMessages}`,
        code: 'VALIDATION_ERROR',
        errors: issues,
      });
    }

    req.params = result.data;
    next();
  };
};

export { z };
export default {
  validateRequest,
  validateRequestBody,
  validateQueryParams,
  validateUrlParams,
  z,
};
