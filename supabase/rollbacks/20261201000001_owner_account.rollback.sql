-- Rollback for 20261201000001_owner_account.sql
--
-- Restores the two functions to their previous bodies. It does NOT delete
-- the operator's admins row or lower their plan: those are data, and
-- reversing them would take away access from a live account. Remove the
-- row by hand if that is genuinely intended:
--
--   DELETE FROM public.admins
--    WHERE user_id = (SELECT id FROM public.profiles
--                      WHERE lower(email) = 'outshipai@gmail.com');

BEGIN;

-- handle_new_user: back to the version that relied on the column default.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  INSERT INTO public.profiles (id, email, name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'name', NEW.raw_user_meta_data->>'full_name'))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $fn$;

-- enforce_lead_cap: back to the version with no admin bypass.
CREATE OR REPLACE FUNCTION public.enforce_lead_cap()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  cap INTEGER;
BEGIN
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

COMMIT;
