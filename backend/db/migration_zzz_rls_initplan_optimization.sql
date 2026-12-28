-- ============================================================================
-- Migration: RLS InitPlan Performance Optimization (Forward Fix)
-- ============================================================================
-- Rewrites bare auth.uid() and auth.role() calls inside public-schema RLS
-- policies to (SELECT auth.uid()) and (SELECT auth.role()) so PostgreSQL
-- evaluates them once per query (InitPlan) instead of once per scanned row.
--
-- Does NOT alter already-applied migration files or checksums.
-- Safe and idempotent: can be executed repeatedly on existing databases.
-- ============================================================================

DO $$
DECLARE
  pol RECORD;
  new_qual TEXT;
  new_with_check TEXT;
  unwrapped_qual TEXT;
  unwrapped_with_check TEXT;
  roles_sql TEXT;
  cmd_sql TEXT;
  create_sql TEXT;
  updated_count INTEGER := 0;
BEGIN
  FOR pol IN
    SELECT
      schemaname,
      tablename,
      policyname,
      permissive,
      roles,
      cmd,
      qual,
      with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        COALESCE(qual, '') ~* 'auth\.(uid|role)\(\)'
        OR COALESCE(with_check, '') ~* 'auth\.(uid|role)\(\)'
      )
  LOOP
    new_qual := pol.qual;
    new_with_check := pol.with_check;

    -- Two-pass idempotent rewrite so already-wrapped (SELECT auth.uid()) /
    -- ( SELECT auth.uid() AS uid) expressions are never double-wrapped.
    IF new_qual IS NOT NULL THEN
      new_qual := regexp_replace(new_qual, '\(\s*select\s+auth\.uid\(\)(\s+as\s+[a-z_][a-z0-9_]*)?\s*\)', '__OPT_AUTH_UID__', 'gi');
      new_qual := regexp_replace(new_qual, 'auth\.uid\(\)', '(SELECT auth.uid())', 'gi');
      new_qual := replace(new_qual, '__OPT_AUTH_UID__', '(SELECT auth.uid())');

      new_qual := regexp_replace(new_qual, '\(\s*select\s+auth\.role\(\)(\s+as\s+[a-z_][a-z0-9_]*)?\s*\)', '__OPT_AUTH_ROLE__', 'gi');
      new_qual := regexp_replace(new_qual, 'auth\.role\(\)', '(SELECT auth.role())', 'gi');
      new_qual := replace(new_qual, '__OPT_AUTH_ROLE__', '(SELECT auth.role())');
    END IF;

    IF new_with_check IS NOT NULL THEN
      new_with_check := regexp_replace(new_with_check, '\(\s*select\s+auth\.uid\(\)(\s+as\s+[a-z_][a-z0-9_]*)?\s*\)', '__OPT_AUTH_UID__', 'gi');
      new_with_check := regexp_replace(new_with_check, 'auth\.uid\(\)', '(SELECT auth.uid())', 'gi');
      new_with_check := replace(new_with_check, '__OPT_AUTH_UID__', '(SELECT auth.uid())');

      new_with_check := regexp_replace(new_with_check, '\(\s*select\s+auth\.role\(\)(\s+as\s+[a-z_][a-z0-9_]*)?\s*\)', '__OPT_AUTH_ROLE__', 'gi');
      new_with_check := regexp_replace(new_with_check, 'auth\.role\(\)', '(SELECT auth.role())', 'gi');
      new_with_check := replace(new_with_check, '__OPT_AUTH_ROLE__', '(SELECT auth.role())');
    END IF;

    -- Skip policies that already only contain wrapped (SELECT auth.uid()/role()) calls
    unwrapped_qual := regexp_replace(COALESCE(pol.qual, ''), '\(\s*select\s+auth\.(uid|role)\(\)(\s+as\s+[a-z_][a-z0-9_]*)?\s*\)', '', 'gi');
    unwrapped_with_check := regexp_replace(COALESCE(pol.with_check, ''), '\(\s*select\s+auth\.(uid|role)\(\)(\s+as\s+[a-z_][a-z0-9_]*)?\s*\)', '', 'gi');
    IF unwrapped_qual !~* 'auth\.(uid|role)\(\)'
       AND unwrapped_with_check !~* 'auth\.(uid|role)\(\)' THEN
      CONTINUE;
    END IF;

    -- Build role list
    SELECT string_agg(
      CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END,
      ', '
    )
    INTO roles_sql
    FROM unnest(pol.roles) AS r;

    cmd_sql := CASE pol.cmd
      WHEN 'ALL' THEN 'FOR ALL'
      WHEN 'SELECT' THEN 'FOR SELECT'
      WHEN 'INSERT' THEN 'FOR INSERT'
      WHEN 'UPDATE' THEN 'FOR UPDATE'
      WHEN 'DELETE' THEN 'FOR DELETE'
      ELSE 'FOR ' || pol.cmd
    END;

    create_sql := format(
      'CREATE POLICY %I ON %I.%I AS %s %s TO %s',
      pol.policyname,
      pol.schemaname,
      pol.tablename,
      pol.permissive,
      cmd_sql,
      COALESCE(roles_sql, 'PUBLIC')
    );

    IF new_qual IS NOT NULL THEN
      create_sql := create_sql || format(' USING (%s)', new_qual);
    END IF;

    IF new_with_check IS NOT NULL THEN
      create_sql := create_sql || format(' WITH CHECK (%s)', new_with_check);
    END IF;

    BEGIN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
      EXECUTE create_sql;
      updated_count := updated_count + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Skipped RLS InitPlan rewrite for %.% policy "%": %',
        pol.schemaname, pol.tablename, pol.policyname, SQLERRM;
    END;
  END LOOP;

  RAISE NOTICE 'RLS InitPlan optimization complete. Policies rewritten: %', updated_count;
END $$;
