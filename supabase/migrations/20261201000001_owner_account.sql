-- ============================================================
-- OWNER ACCOUNT — the platform operator's own login gets full access
--
-- There is exactly one operator account. The grant happens at signup
-- rather than by hand-editing a row, so it cannot be forgotten if the
-- account is ever deleted and recreated.
--
-- What "full access" honestly means:
--   * plan = 'agency'  -> every paid feature, unlimited campaigns,
--                         5,000 leads before the cap below applies
--   * admins row       -> the admin console, and the lead cap is skipped
--   * daily emails     -> 500 on a free @gmail.com, 2,000 on Workspace.
--     That ceiling is enforced in send-worker from the Gmail account type,
--     not from the plan, because Google enforces it. Writing a bigger
--     number into plan_limits would change nothing except the claim.
--
-- Why 'agency' and not a new 'owner' plan: effective_plan() only accepts
-- free/starter/growth/agency, and every limit reader in the edge functions
-- keys off that same set. A new plan name would silently resolve to
-- 'starter' (50/day) in send-worker until three functions were redeployed.
-- Agency is already the top tier; the only thing it caps that the operator
-- should not be capped on is leads, which the trigger below handles.
-- ============================================================

-- ── 1. Grant at signup ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_owner_email CONSTANT text := 'outshipai@gmail.com';
  v_is_owner    boolean;
BEGIN
  v_is_owner := lower(coalesce(NEW.email, '')) = v_owner_email;

  INSERT INTO public.profiles (id, email, name, plan)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'name', NEW.raw_user_meta_data->>'full_name'),
    -- Explicit, not the column default: the default is 'free' and the
    -- owner must never be created on it by accident.
    CASE WHEN v_is_owner THEN 'agency' ELSE 'free' END
  )
  ON CONFLICT (id) DO NOTHING;

  IF v_is_owner THEN
    INSERT INTO public.admins (user_id, note)
    VALUES (NEW.id, 'platform owner')
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END; $fn$;

-- ── 2. No lead cap for the operator ─────────────────────────
-- Checked against public.admins, which has no write path for any client,
-- rather than against an email on the row (a row the user can update).
CREATE OR REPLACE FUNCTION public.enforce_lead_cap()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  cap INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.admins WHERE user_id = NEW.user_id) THEN
    RETURN NEW;
  END IF;

  SELECT leads INTO cap
    FROM public.plan_limits
   WHERE plan = public.effective_plan(NEW.user_id);

  IF cap IS NULL THEN
    RETURN NEW;
  END IF;

  IF (SELECT count(*) FROM public.leads WHERE user_id = NEW.user_id) >= cap THEN
    RAISE EXCEPTION 'Lead limit reached for your plan (%). Delete some leads or upgrade.', cap
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END; $fn$;

-- ── 3. If the account already exists, grant it now ──────────
-- No-op today (no such profile), but makes the migration correct on any
-- environment where the operator signed up before this ran.
UPDATE public.profiles
   SET plan = 'agency'
 WHERE lower(email) = 'outshipai@gmail.com';

INSERT INTO public.admins (user_id, note)
SELECT id, 'platform owner'
  FROM public.profiles
 WHERE lower(email) = 'outshipai@gmail.com'
ON CONFLICT (user_id) DO NOTHING;
