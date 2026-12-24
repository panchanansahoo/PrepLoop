-- ============================================================================
-- Migration: RLS & Trigger Security Hardening v2 (Forward Fix)
-- ============================================================================
-- Remediates security gaps in earlier RLS hardening migrations without
-- altering already-applied migration checksums in public._schema_migrations:
--   1. Replaces SECURITY DEFINER on protect_* trigger functions with
--      SECURITY INVOKER + SET search_path = '' so current_user reflects the
--      actual caller role ('anon' / 'authenticated') instead of the definer.
--   2. Fixes NULL bypass in protect_peer_room_scores() by using
--      IS DISTINCT FROM instead of != against OLD.interviewer_id, and protects
--      feedback_notes from non-interviewer tampering.
--   3. Removes public/non-participant waiting-room exposure from
--      peer_interview_rooms SELECT policy and restricts UPDATE to participants.
--   4. Hardens protect_interview_session_scores() to fire BEFORE INSERT OR
--      UPDATE and guard both score and feedback columns (schema-safe via
--      to_jsonb() across both migration_ai_features and standalone schemas).
--   5. Rejects NULL scopes explicitly in protect_api_key_scopes().
--   6. Guards status and current_round in protect_multi_round_session_scores().
--   7. Fixes SECURITY DEFINER + current_user check in
--      protect_sensitive_profile_columns() on public.profiles.
--
-- Safe and idempotent: can be executed repeatedly on existing databases.
-- ============================================================================

-- ============================================================================
-- 1. PEER INTERVIEW ROOMS: RLS & Trigger Hardening
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'peer_interview_rooms'
  ) THEN
    ALTER TABLE public.peer_interview_rooms ENABLE ROW LEVEL SECURITY;

    -- Remove public waiting-room read exposure (joins/reads go through backend API)
    DROP POLICY IF EXISTS "Users can view rooms they participate in or waiting rooms" ON public.peer_interview_rooms;
    DROP POLICY IF EXISTS "Users can view rooms they participate in" ON public.peer_interview_rooms;
    CREATE POLICY "Users can view rooms they participate in"
      ON public.peer_interview_rooms
      FOR SELECT
      TO authenticated
      USING (
        (SELECT auth.uid()) = interviewer_id
        OR (SELECT auth.uid()) = candidate_id
      );

    -- Restrict updates strictly to room participants
    DROP POLICY IF EXISTS "Participants can update their peer rooms" ON public.peer_interview_rooms;
    DROP POLICY IF EXISTS "Participants and candidates can update peer rooms" ON public.peer_interview_rooms;
    CREATE POLICY "Participants and candidates can update peer rooms"
      ON public.peer_interview_rooms
      FOR UPDATE
      TO authenticated
      USING (
        (SELECT auth.uid()) = interviewer_id
        OR (SELECT auth.uid()) = candidate_id
      )
      WITH CHECK (
        (SELECT auth.uid()) = interviewer_id
        OR (SELECT auth.uid()) = candidate_id
      );

    CREATE OR REPLACE FUNCTION public.protect_peer_room_scores()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = ''
    AS $fn$
    BEGIN
      IF (
        current_user IN ('anon', 'authenticated')
        OR (auth.jwt() IS NOT NULL AND COALESCE(auth.role(), '') IN ('anon', 'authenticated'))
      ) THEN
        IF (SELECT auth.uid()) IS DISTINCT FROM OLD.interviewer_id THEN
          IF NEW.scores IS DISTINCT FROM OLD.scores THEN
            RAISE EXCEPTION 'Security violation: Candidates cannot modify peer interview scores.'
              USING ERRCODE = '42501';
          END IF;
          IF NEW.interviewer_id IS DISTINCT FROM OLD.interviewer_id THEN
            RAISE EXCEPTION 'Security violation: Interviewer cannot be modified.'
              USING ERRCODE = '42501';
          END IF;
          IF NEW.feedback_notes IS DISTINCT FROM OLD.feedback_notes THEN
            RAISE EXCEPTION 'Security violation: Candidates cannot modify interviewer feedback notes.'
              USING ERRCODE = '42501';
          END IF;
        END IF;
      END IF;
      RETURN NEW;
    END;
    $fn$;

    DROP TRIGGER IF EXISTS trg_protect_peer_room_scores ON public.peer_interview_rooms;
    CREATE TRIGGER trg_protect_peer_room_scores
      BEFORE UPDATE ON public.peer_interview_rooms
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_peer_room_scores();
  END IF;
END $$;


-- ============================================================================
-- 2. CHALLENGE SUBMISSIONS: SECURITY INVOKER Trigger Fix
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'challenge_submissions'
  ) THEN
    CREATE OR REPLACE FUNCTION public.protect_challenge_submission_scores()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = ''
    AS $fn$
    BEGIN
      IF (
        current_user IN ('anon', 'authenticated')
        OR (auth.jwt() IS NOT NULL AND COALESCE(auth.role(), '') IN ('anon', 'authenticated'))
      ) THEN
        IF TG_OP = 'INSERT' THEN
          IF NEW.status = 'passed' OR COALESCE(NEW.score_awarded, 0) > 0 THEN
            RAISE EXCEPTION 'Security violation: Submission status and scores must be evaluated server-side.'
              USING ERRCODE = '42501';
          END IF;
        ELSIF TG_OP = 'UPDATE' THEN
          IF NEW.status IS DISTINCT FROM OLD.status OR NEW.score_awarded IS DISTINCT FROM OLD.score_awarded THEN
            RAISE EXCEPTION 'Security violation: Submission status and scores cannot be modified by clients.'
              USING ERRCODE = '42501';
          END IF;
        END IF;
      END IF;
      RETURN NEW;
    END;
    $fn$;

    DROP TRIGGER IF EXISTS trg_protect_challenge_submission_scores ON public.challenge_submissions;
    CREATE TRIGGER trg_protect_challenge_submission_scores
      BEFORE INSERT OR UPDATE ON public.challenge_submissions
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_challenge_submission_scores();
  END IF;
END $$;


-- ============================================================================
-- 3. API KEYS: SECURITY INVOKER + NULL Scope Rejection
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'api_keys'
  ) THEN
    CREATE OR REPLACE FUNCTION public.protect_api_key_scopes()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = ''
    AS $fn$
    BEGIN
      IF (
        current_user IN ('anon', 'authenticated')
        OR (auth.jwt() IS NOT NULL AND COALESCE(auth.role(), '') IN ('anon', 'authenticated'))
      ) THEN
        IF NEW.scopes IS NULL THEN
          RAISE EXCEPTION 'Security violation: API key scopes cannot be NULL.'
            USING ERRCODE = '42501';
        END IF;
        IF NEW.scopes @> ARRAY['*']::TEXT[] THEN
          RAISE EXCEPTION 'Security violation: Wildcard scope is reserved for platform administrators.'
            USING ERRCODE = '42501';
        END IF;
        IF NOT (NEW.scopes <@ ARRAY['interviews:read', 'interviews:write', 'interview:read', 'interview:write']::TEXT[]) THEN
          RAISE EXCEPTION 'Security violation: Unauthorized API key scope requested.'
            USING ERRCODE = '42501';
        END IF;
      END IF;
      RETURN NEW;
    END;
    $fn$;

    DROP TRIGGER IF EXISTS trg_protect_api_key_scopes ON public.api_keys;
    CREATE TRIGGER trg_protect_api_key_scopes
      BEFORE INSERT OR UPDATE ON public.api_keys
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_api_key_scopes();
  END IF;
END $$;


-- ============================================================================
-- 4. INTERVIEW SESSIONS: Guard INSERT & UPDATE for Scores and Feedback
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'interview_sessions'
  ) THEN
    ALTER TABLE public.interview_sessions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "Users can update their own interview sessions" ON public.interview_sessions;
    CREATE POLICY "Users can update their own interview sessions"
      ON public.interview_sessions
      FOR UPDATE
      TO authenticated
      USING ((SELECT auth.uid()) = user_id)
      WITH CHECK ((SELECT auth.uid()) = user_id);

    -- Schema-safe via to_jsonb() so this trigger works whether interview_sessions
    -- was created by migration_ai_features.sql (interview_score / performance_metrics /
    -- recommendations) or standalone migration_rls_security_hardening.sql
    -- (overall_score / feedback).
    CREATE OR REPLACE FUNCTION public.protect_interview_session_scores()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = ''
    AS $fn$
    DECLARE
      new_row JSONB;
      old_row JSONB;
    BEGIN
      IF (
        current_user IN ('anon', 'authenticated')
        OR (auth.jwt() IS NOT NULL AND COALESCE(auth.role(), '') IN ('anon', 'authenticated'))
      ) THEN
        new_row := to_jsonb(NEW);

        IF TG_OP = 'INSERT' THEN
          IF (new_row ? 'overall_score' AND new_row -> 'overall_score' <> 'null'::jsonb)
             OR (new_row ? 'interview_score' AND new_row -> 'interview_score' <> 'null'::jsonb)
             OR (new_row ? 'communication_clarity_score' AND new_row -> 'communication_clarity_score' <> 'null'::jsonb)
             OR (new_row ? 'problem_solving_score' AND new_row -> 'problem_solving_score' <> 'null'::jsonb)
             OR (new_row ? 'technical_depth_score' AND new_row -> 'technical_depth_score' <> 'null'::jsonb)
             OR (new_row ? 'feedback' AND new_row -> 'feedback' NOT IN ('null'::jsonb, '{}'::jsonb))
             OR (new_row ? 'performance_metrics' AND new_row -> 'performance_metrics' NOT IN ('null'::jsonb, '{}'::jsonb))
             OR (new_row ? 'recommendations' AND new_row -> 'recommendations' <> 'null'::jsonb AND btrim(new_row ->> 'recommendations') <> '') THEN
            RAISE EXCEPTION 'Security violation: Interview session scores and feedback must be evaluated server-side.'
              USING ERRCODE = '42501';
          END IF;
        ELSIF TG_OP = 'UPDATE' THEN
          old_row := to_jsonb(OLD);

          IF (new_row -> 'overall_score' IS DISTINCT FROM old_row -> 'overall_score')
             OR (new_row -> 'interview_score' IS DISTINCT FROM old_row -> 'interview_score')
             OR (new_row -> 'communication_clarity_score' IS DISTINCT FROM old_row -> 'communication_clarity_score')
             OR (new_row -> 'problem_solving_score' IS DISTINCT FROM old_row -> 'problem_solving_score')
             OR (new_row -> 'technical_depth_score' IS DISTINCT FROM old_row -> 'technical_depth_score')
             OR (new_row -> 'feedback' IS DISTINCT FROM old_row -> 'feedback')
             OR (new_row -> 'performance_metrics' IS DISTINCT FROM old_row -> 'performance_metrics')
             OR (new_row -> 'recommendations' IS DISTINCT FROM old_row -> 'recommendations') THEN
            RAISE EXCEPTION 'Security violation: Users cannot directly modify interview session scores or feedback.'
              USING ERRCODE = '42501';
          END IF;
        END IF;
      END IF;
      RETURN NEW;
    END;
    $fn$;

    DROP TRIGGER IF EXISTS trg_protect_interview_session_scores ON public.interview_sessions;
    CREATE TRIGGER trg_protect_interview_session_scores
      BEFORE INSERT OR UPDATE ON public.interview_sessions
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_interview_session_scores();
  END IF;
END $$;


-- ============================================================================
-- 5. MULTI-ROUND SESSIONS: Guard Scores, Decisions, Status & Current Round
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'multi_round_sessions'
  ) THEN
    CREATE OR REPLACE FUNCTION public.protect_multi_round_session_scores()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = ''
    AS $fn$
    BEGIN
      IF (
        current_user IN ('anon', 'authenticated')
        OR (auth.jwt() IS NOT NULL AND COALESCE(auth.role(), '') IN ('anon', 'authenticated'))
      ) THEN
        IF TG_OP = 'INSERT' THEN
          IF (NEW.round_scores IS NOT NULL AND jsonb_array_length(NEW.round_scores) > 0)
             OR NEW.hiring_decision IS NOT NULL
             OR COALESCE(NEW.status, 'in_progress') <> 'in_progress'
             OR COALESCE(NEW.current_round, 0) <> 0 THEN
            RAISE EXCEPTION 'Security violation: Initial round scores, hiring decision, status, and round progress must be set server-side.'
              USING ERRCODE = '42501';
          END IF;
        ELSIF TG_OP = 'UPDATE' THEN
          IF NEW.round_scores IS DISTINCT FROM OLD.round_scores THEN
            RAISE EXCEPTION 'Security violation: Candidates cannot modify multi-round session scores.'
              USING ERRCODE = '42501';
          END IF;
          IF NEW.hiring_decision IS DISTINCT FROM OLD.hiring_decision THEN
            RAISE EXCEPTION 'Security violation: Candidates cannot modify hiring decisions.'
              USING ERRCODE = '42501';
          END IF;
          IF NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION 'Security violation: Candidates cannot modify multi-round session status.'
              USING ERRCODE = '42501';
          END IF;
          IF NEW.current_round IS DISTINCT FROM OLD.current_round THEN
            RAISE EXCEPTION 'Security violation: Candidates cannot modify multi-round session progress.'
              USING ERRCODE = '42501';
          END IF;
        END IF;
      END IF;
      RETURN NEW;
    END;
    $fn$;

    DROP TRIGGER IF EXISTS trg_protect_multi_round_session_scores ON public.multi_round_sessions;
    CREATE TRIGGER trg_protect_multi_round_session_scores
      BEFORE INSERT OR UPDATE ON public.multi_round_sessions
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_multi_round_session_scores();
  END IF;
END $$;


-- ============================================================================
-- 6. PROFILES: SECURITY INVOKER Fix for Sensitive Column Protection
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'profiles'
  ) THEN
    CREATE OR REPLACE FUNCTION public.protect_sensitive_profile_columns()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = ''
    AS $fn$
    BEGIN
      IF (
        current_user IN ('anon', 'authenticated')
        OR (auth.jwt() IS NOT NULL AND COALESCE(auth.role(), '') IN ('anon', 'authenticated'))
      ) THEN
        IF NEW.role IS DISTINCT FROM OLD.role THEN
          RAISE EXCEPTION 'Security violation: Users cannot modify their own role.'
            USING ERRCODE = '42501';
        END IF;
        IF NEW.coins IS DISTINCT FROM OLD.coins THEN
          RAISE EXCEPTION 'Security violation: Users cannot directly modify their coins balance.'
            USING ERRCODE = '42501';
        END IF;
        IF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
          RAISE EXCEPTION 'Security violation: Users cannot directly modify their email verification status.'
            USING ERRCODE = '42501';
        END IF;
      END IF;
      RETURN NEW;
    END;
    $fn$;

    DROP TRIGGER IF EXISTS trg_protect_sensitive_profile_columns ON public.profiles;
    CREATE TRIGGER trg_protect_sensitive_profile_columns
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_sensitive_profile_columns();
  END IF;
END $$;
