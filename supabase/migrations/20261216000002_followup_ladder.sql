-- ============================================================
-- Follow-up ladder: day 3, 10, 21, 45, then a 6-month re-touch loop
-- ============================================================
-- Two touches (day 3, day 10) were chosen to protect a consumer Gmail's
-- volume. The owner wants more persistence, but not the 90-day-forever loop
-- that reads as spam. This is the agreed shape:
--
--   step 2  day 3
--   step 3  day 10
--   step 4  day 21
--   step 5  day 45
--   after the last step: one email every followup_loop_days days (180)
--
-- delay_days stays CUMULATIVE from the initial email, same as the engine.
-- The loop is measured from the last touch, because it is a re-touch rather
-- than an anniversary.
--
-- Loop is opt-out-able: followup_loop_days NULL = stop after the last step
-- (previous behaviour). Existing campaigns default to 180, matching the
-- product decision; the app can set NULL per campaign later.

BEGIN;

-- ── 1. Loop length per campaign ─────────────────────────────
ALTER TABLE public.campaigns
  ADD COLUMN IF NOT EXISTS followup_loop_days integer DEFAULT 180;

COMMENT ON COLUMN public.campaigns.followup_loop_days IS
  'Days between re-touches after the last scheduled follow-up. NULL = stop after the last step.';

-- ── 2. NEW campaigns inherit the five-step ladder ───────────
CREATE OR REPLACE FUNCTION public.create_default_follow_ups()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  IF NEW.followups_enabled = true OR NEW.followups_enabled IS NULL THEN
    INSERT INTO public.follow_up_sequences (user_id, campaign_id, step_number, delay_days, active)
    VALUES
      (NEW.user_id, NEW.id, 2, 3, true),    -- +3 days
      (NEW.user_id, NEW.id, 3, 10, true),   -- +10 days
      (NEW.user_id, NEW.id, 4, 21, true),   -- +21 days
      (NEW.user_id, NEW.id, 5, 45, true);   -- +45 days
  END IF;
  RETURN NEW;
END;
$function$;

-- ── 3. Rewrite EXISTING enabled campaigns to the same ladder ─
DELETE FROM public.follow_up_sequences;

INSERT INTO public.follow_up_sequences (user_id, campaign_id, step_number, delay_days, active)
SELECT
  c.user_id,
  c.id,
  v.step_number,
  v.delay_days,
  true
FROM public.campaigns c
CROSS JOIN (VALUES
  (2, 3),
  (3, 10),
  (4, 21),
  (5, 45)
) AS v(step_number, delay_days)
WHERE c.followups_enabled IS DISTINCT FROM false;

-- ── 4. Engine: loop after the last step ─────────────────────
CREATE OR REPLACE FUNCTION public.advance_lead_followup(p_lead_id uuid, p_campaign_id uuid, p_current_step integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_next_step integer;
  v_next_delay integer;
  v_next_at timestamp with time zone;
  v_initial_sent_at timestamp with time zone;
  v_loop_days integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.leads WHERE id = p_lead_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_next_step := p_current_step + 1;

  SELECT delay_days INTO v_next_delay
  FROM public.follow_up_sequences
  WHERE campaign_id = p_campaign_id AND step_number = v_next_step AND active = true
  LIMIT 1;

  IF v_next_delay IS NULL THEN
    -- No scheduled step left. A campaign may ask for a slow re-touch loop
    -- (180 days = twice a year); without one the lead is finished.
    SELECT followup_loop_days INTO v_loop_days
    FROM public.campaigns WHERE id = p_campaign_id;

    IF v_loop_days IS NOT NULL AND v_loop_days > 0 THEN
      UPDATE public.leads SET
        followup_step = v_next_step,
        followup_status = 'active',
        next_followup_at = now() + (v_loop_days || ' days')::interval
      WHERE id = p_lead_id;
    ELSE
      UPDATE public.leads SET
        followup_step = p_current_step,
        followup_status = 'completed',
        next_followup_at = NULL
      WHERE id = p_lead_id;
    END IF;
  ELSE
    SELECT sent_at INTO v_initial_sent_at
    FROM public.emails_sent
    WHERE lead_id = p_lead_id AND campaign_id = p_campaign_id AND sequence = 1
    LIMIT 1;

    IF v_initial_sent_at IS NOT NULL THEN
      v_next_at := v_initial_sent_at + (v_next_delay || ' days')::interval;
    ELSE
      v_next_at := now() + (v_next_delay || ' days')::interval;
    END IF;

    UPDATE public.leads SET
      followup_step = p_current_step,
      followup_status = 'active',
      next_followup_at = v_next_at
    WHERE id = p_lead_id;
  END IF;
END;
$function$;

COMMIT;
