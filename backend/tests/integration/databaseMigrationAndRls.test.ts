import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Database Migrations, Indexes & RLS Security Contracts', () => {
  const dbDir = path.resolve(__dirname, '../../db');

  it('verifies all registered SQL migrations in manifest exist and are non-empty', () => {
    const manifestPath = path.join(dbDir, 'MIGRATIONS_MANIFEST.md');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const content = fs.readFileSync(manifestPath, 'utf8');
    const sqlMatches = content.match(/migration_[a-z0-9_]+\.sql/g) || [];
    const uniqueFiles = Array.from(new Set(sqlMatches));
    expect(uniqueFiles.length).toBeGreaterThan(30);

    for (const sqlFile of uniqueFiles) {
      const filePath = path.join(dbDir, sqlFile);
      expect(fs.existsSync(filePath), `Missing SQL migration: ${sqlFile}`).toBe(true);
      const stat = fs.statSync(filePath);
      expect(stat.size).toBeGreaterThan(0);
    }
  });

  it('verifies Row-Level Security (RLS) policies exist for multi-tenant data isolation', () => {
    const rlsFile = path.join(dbDir, 'migration_rls_security_hardening.sql');
    const profileRlsFile = path.join(dbDir, 'migration_enable_profiles_rls.sql');
    expect(fs.existsSync(rlsFile)).toBe(true);
    expect(fs.existsSync(profileRlsFile)).toBe(true);
    const sql = `${fs.readFileSync(rlsFile, 'utf8')}\n${fs.readFileSync(profileRlsFile, 'utf8')}`;

    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('CREATE POLICY');
    expect(sql).toContain('auth.uid()');

    // Verify key sensitive tables are protected
    const sensitiveTables = [
      'profiles',
      'peer_interview_rooms',
      'community_challenges',
      'challenge_submissions',
      'api_keys',
      'webhook_subscriptions',
      'user_streaks',
      'user_badges',
    ];

    for (const table of sensitiveTables) {
      expect(
        sql.includes(table),
        `Expected RLS security hardening migration to configure policies for ${table}`
      ).toBe(true);
    }
  });

  it('verifies core query indexes cover high-frequency problem and interview lookups', () => {
    const v1Path = path.join(dbDir, 'migration_core_query_indexes.sql');
    const v2Path = path.join(dbDir, 'migration_core_query_indexes_v2.sql');
    const v3Path = path.join(dbDir, 'migration_performance_indexes_v3.sql');

    expect(fs.existsSync(v1Path)).toBe(true);
    expect(fs.existsSync(v2Path)).toBe(true);
    expect(fs.existsSync(v3Path)).toBe(true);

    const v1 = fs.readFileSync(v1Path, 'utf8');
    const v2 = fs.readFileSync(v2Path, 'utf8');
    const v3 = fs.readFileSync(v3Path, 'utf8');
    const combined = `${v1}\n${v2}\n${v3}`;

    expect(combined).toContain('idx_mock_interviews_user_started');
    expect(combined).toContain('idx_mock_interviews_user_type');
    expect(combined).toContain('idx_user_progress_user_status');
    expect(combined).toContain('idx_problems_difficulty_pattern');
    expect(combined).toContain('idx_submissions_user_problem');
    expect(combined).toContain('idx_profiles_subscription_tier');
    expect(combined).toContain('idx_submissions_submitted_at');
    expect(combined).toContain('idx_checkpoints_session_user');
    expect(combined).toContain('idx_career_ops_user_date');
  });

  it('verifies atomic coin transactions and idempotency constraints are declared', () => {
    const atomicPath = path.join(dbDir, 'migration_atomic_coin_transactions.sql');
    const idempotencyPath = path.join(dbDir, 'migration_coin_transaction_idempotency.sql');

    expect(fs.existsSync(atomicPath)).toBe(true);
    expect(fs.existsSync(idempotencyPath)).toBe(true);

    const atomicSql = fs.readFileSync(atomicPath, 'utf8');
    const idempotencySql = fs.readFileSync(idempotencyPath, 'utf8');

    expect(atomicSql).toContain('coin_transactions');
    expect(idempotencySql).toContain('reference_key');
  });

  it('verifies P2 performance composite indexes for hot query paths are declared', () => {
    const rlsFile = path.join(dbDir, 'migration_rls_security_hardening.sql');
    expect(fs.existsSync(rlsFile)).toBe(true);
    const sql = fs.readFileSync(rlsFile, 'utf8');

    expect(sql).toContain('idx_submissions_user_status_date');
    expect(sql).toContain('idx_interview_sessions_user_date');
    expect(sql).toContain('idx_coin_transactions_user_date');
    expect(sql).toContain('idx_challenge_submissions_user_challenge');
  });

  it('verifies connection pool statement and query timeouts are configured with 30s guardrails', async () => {
    const { poolConfig } = await import('../../config/db.js');
    expect(poolConfig).toBeDefined();
    expect(poolConfig.statement_timeout).toBe(30000);
    expect(poolConfig.query_timeout).toBe(30000);
  });

  it('verifies forward RLS & trigger hardening v2 fixes SECURITY DEFINER, NULL bypasses, and coverage gaps', () => {
    const v2File = path.join(dbDir, 'migration_zz_rls_trigger_hardening_v2.sql');
    expect(fs.existsSync(v2File)).toBe(true);
    const rawSql = fs.readFileSync(v2File, 'utf8');
    const sql = rawSql.replace(/--.*$/gm, '');

    // No SECURITY DEFINER on protect_* trigger functions (use SECURITY INVOKER + empty search_path)
    expect(sql).not.toMatch(/\bSECURITY\s+DEFINER\b/i);
    expect((sql.match(/\bSECURITY\s+INVOKER\b/gi) || []).length).toBe(6);
    expect(sql).toContain("SET search_path = ''");

    // Fixes NULL bypass on peer_interview_rooms interviewer check and protects feedback_notes
    expect(sql).toContain('IS DISTINCT FROM OLD.interviewer_id');
    expect(sql).toContain('NEW.feedback_notes IS DISTINCT FROM OLD.feedback_notes');

    // Removes public waiting-room SELECT exposure and scopes policies to authenticated
    expect(sql).toContain('DROP POLICY IF EXISTS "Users can view rooms they participate in or waiting rooms"');
    expect(sql).not.toMatch(/OR\s+status\s*=\s*'waiting'/i);

    // Guards interview_sessions on both INSERT and UPDATE across score and feedback columns
    expect(sql).toContain('BEFORE INSERT OR UPDATE ON public.interview_sessions');
    expect(sql).toContain("'interview_score'");
    expect(sql).toContain("'overall_score'");
    expect(sql).toContain("'feedback'");
    expect(sql).toContain("'performance_metrics'");
    expect(sql).toContain("'recommendations'");

    // Explicitly rejects NULL scopes on api_keys
    expect(sql).toContain('IF NEW.scopes IS NULL THEN');

    // Protects multi_round_sessions status and current_round
    expect(sql).toContain('NEW.status IS DISTINCT FROM OLD.status');
    expect(sql).toContain('NEW.current_round IS DISTINCT FROM OLD.current_round');

    // Also verifies master_setup.sql uses SECURITY INVOKER for protect_sensitive_profile_columns
    const masterSql = fs.readFileSync(path.join(dbDir, 'master_setup.sql'), 'utf8');
    const fnMatch = masterSql.match(/CREATE OR REPLACE FUNCTION public\.protect_sensitive_profile_columns\(\)[\s\S]*?\$\$;/);
    expect(fnMatch, 'Expected protect_sensitive_profile_columns in master_setup.sql').not.toBeNull();
    expect(fnMatch![0]).toMatch(/SECURITY INVOKER/i);
    expect(fnMatch![0]).not.toMatch(/SECURITY DEFINER/i);
  });
});
