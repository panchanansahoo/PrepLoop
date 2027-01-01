/**
 * Startup Environment Validation
 * 
 * Implements fail-fast pattern for production configuration validation.
 * Inspired by concurrently v9's strict initialization checks.
 * 
 * Validates:
 * - Database connectivity environment variables
 * - Security-critical JWT configuration
 * - Production vs development configuration appropriateness
 * 
 * Pattern: Validate early, fail immediately, never start with insecure config
 */

import { CRITICAL_ENV_VARS, isPlaceholderEnvValue } from './envValidation.js';

const INSECURE_JWT_DEFAULT = 'preploop-jwt-secret-key';

/**
 * Get list of validation errors for current environment
 * @returns {string[]} Array of validation error messages (empty if valid)
 */
export function getProductionEnvValidationErrors() {
  const isProduction = process.env.NODE_ENV === 'production';
  const errors = [];

  // Check Supabase configuration
  if (!process.env.SUPABASE_URL) {
    errors.push('❌ SUPABASE_URL is not configured. Database connectivity will fail.');
  }

  if (!process.env.SUPABASE_ANON_KEY) {
    errors.push('❌ SUPABASE_ANON_KEY is not configured. Client-side API calls will fail.');
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    errors.push('❌ SUPABASE_SERVICE_ROLE_KEY is not configured. Server-side operations will fail.');
  }

  // Database and HR configuration checks
  if (process.env.HR_AUTH_ENABLED === 'true' && !process.env.DATABASE_URL) {
    if (isProduction) {
      errors.push('❌ DATABASE_URL is required when HR_AUTH_ENABLED=true for HR portal queries.');
    } else {
      console.warn('⚠️  DATABASE_URL is not configured while HR_AUTH_ENABLED=true. Direct PostgreSQL features will be disabled in development.');
    }
  }

  if (process.env.DATABASE_URL && isPlaceholderEnvValue(process.env.DATABASE_URL) && isProduction) {
    errors.push('🔒 SECURITY FAILURE: DATABASE_URL contains a placeholder value in production.');
  }

  // Security check: reject insecure JWT defaults in production
  if (isProduction) {
    const jwtSecret = process.env.JWT_SECRET || INSECURE_JWT_DEFAULT;
    
    if (jwtSecret === INSECURE_JWT_DEFAULT) {
      errors.push(
        '🔒 SECURITY FAILURE: JWT_SECRET must be explicitly configured in production. ' +
        'Using default secrets exposes authentication to compromise. ' +
        'Set JWT_SECRET environment variable to a strong, random secret.'
      );
    }

    if (!jwtSecret || jwtSecret.length < 32) {
      errors.push(
        '🔒 SECURITY WARNING: JWT_SECRET should be at least 32 characters in production ' +
        `(current: ${jwtSecret?.length || 0} chars).`
      );
    }
  }

  // Bridge PRODUCTION_FRONTEND_URL to FRONTEND_URL if needed
  if (!process.env.FRONTEND_URL && process.env.PRODUCTION_FRONTEND_URL) {
    process.env.FRONTEND_URL = process.env.PRODUCTION_FRONTEND_URL;
  }

  // Check for other critical configurations
  if (isProduction && !process.env.FRONTEND_URL) {
    errors.push('🔒 SECURITY FAILURE: FRONTEND_URL is not configured in production.');
  }

  // Security check: reject placeholder / insecure default values outside test
  const isTest = process.env.NODE_ENV === 'test';
  for (const varName of CRITICAL_ENV_VARS) {
    const value = process.env[varName];
    if (!isPlaceholderEnvValue(value)) continue;
    if (isTest && varName === 'SUPABASE_URL' && /example\.supabase\.co/i.test(value)) continue;
    errors.push(
      `🔒 SECURITY FAILURE: ${varName} contains a placeholder value ("${value}"). ` +
      'Set a real secret before deploying to production.'
    );
  }

  return errors;
}

/**
 * Validate startup environment and throw if critical errors found
 * 
 * Uses fail-fast pattern: throws immediately with all validation errors
 * Does not allow partial failures in production
 * 
 * @throws {Error} If any validation errors are found
 */
export function validateStartupEnv() {
  const errors = getProductionEnvValidationErrors();

  if (errors.length > 0) {
    const fullMessage = [
      '🚨 STARTUP VALIDATION FAILED 🚨',
      'The application cannot start with these configuration issues:',
      '',
      ...errors,
      '',
      'Fix these issues before starting the application.',
    ].join('\n');

    console.error(fullMessage);
    throw new Error(`Startup validation failed: ${errors.length} error(s) found`);
  }

  console.log('✅ Startup environment validation passed');
}

/**
 * Generate debug information about current configuration
 * (Useful for troubleshooting, output safe for logs)
 */
export function getConfigDebugInfo() {
  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    hasSupabaseUrl: !!process.env.SUPABASE_URL,
    hasSupabaseAnonKey: !!process.env.SUPABASE_ANON_KEY,
    hasSupabaseServiceRoleKey: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    hasJwtSecret: !!process.env.JWT_SECRET,
    jwtSecretLength: process.env.JWT_SECRET?.length || 0,
    hasFrontendUrl: !!process.env.FRONTEND_URL,
    timestamp: new Date().toISOString(),
  };
}
