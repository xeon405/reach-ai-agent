-- ============================================================
-- Three-touch follow-up default: day 3, 7, 14, then a 6-month re-touch loop
-- ============================================================
-- The owner's live email rules:
--
--   step 2  day 3
--   step 3  day 7
--   step 4  day 14
--   after the last step: one email every followup_loop_days days (180)
--
-- The old ladder (day 3, 10, 21, 45) dragged a cold thread out for a month and
-- a half. Three short touches stay on the recipient's radar, then the lead is
-- left alone until the slow re-touch. delay_days stays CUMULATIVE from the
-- initial email, same as the engine; the loop is measured from the last touch.
--
-- Scope matches the previous rewrites (20261205120000, 20261216000002):
--   * NEW campaigns inherit the three-step default from the trigger;
--   * EXISTING enabled campaigns are rewritten to the same default;
--   * active leads are rescheduled onto the new timeline;
--   * any lead whose next step no longer exists is completed.
--
-- Loop column and advance_lead_followup() are unchanged: followup_loop_days NULL
-- still ends the ladder after the last scheduled step.

BEGIN;

-- ── 1. NEW default for campaigns created from now on ────────
CREATE OR REPLACE FUNCTION public.create_default_follow_ups()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  IF NEW.followups_enabled = true OR NEW.followups_enabled IS NULL THEN
    INSERT INTO public.follow_up_sequences (user_id, campaign_id, step_number, delay_days, active)
    VALUES
      (NEW.user_id, NEW.id, 2, 3, true),    -- day 3
      (NEW.user_id, NEW.id, 3, 7, true),    -- day 7
      (NEW.user_id, NEW.id, 4, 14, true);   -- day 14
  END IF;
  RETURN NEW;
END;
$function$;

-- ── 2. Rewrite EXISTING enabled campaigns to the same default ──
-- Campaigns with follow-ups switched off keep no rows, exactly as before.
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
  (3, 7),
  (4, 14)
) AS v(step_number, delay_days)
WHERE c.followups_enabled IS DISTINCT FROM false;

-- ── 3. Re-schedule active leads onto the new timeline ───────
-- A lead waiting past step 4 no longer has a scheduled follow-up step, but a
-- campaign with followup_loop_days still owes that lead the slow re-touch:
-- keep it active and schedule the next touch one loop interval after the last
-- email sent. Only campaigns with no loop complete the lead.
WITH schedule AS (
  SELECT
    l.id,
    l.followup_step + 1 AS next_step,
    l.campaign_id,
    COALESCE(
      (SELECT e.sent_at
         FROM public.emails_sent e
        WHERE e.lead_id = l.id
          AND e.campaign_id = l.campaign_id
          AND e.sequence = 1
        LIMIT 1),
      now()
    ) AS initial_sent,
    COALESCE(
      (SELECT max(e.sent_at)
         FROM public.emails_sent e
        WHERE e.lead_id = l.id
          AND e.campaign_id = l.campaign_id),
      now()
    ) AS last_sent
  FROM public.leads l
  WHERE l.followup_status IN ('active', 'sending')
),
next_def AS (
  SELECT
    s.id,
    s.next_step,
    s.initial_sent,
    s.last_sent,
    f.delay_days,
    COALESCE(c.followup_loop_days, 0) AS loop_days
  FROM schedule s
  JOIN public.campaigns c ON c.id = s.campaign_id
  LEFT JOIN public.follow_up_sequences f
    ON f.campaign_id = s.campaign_id
   AND f.step_number = s.next_step
   AND f.active = true
)
UPDATE public.leads l
SET
  followup_status = CASE
    WHEN d.delay_days IS NOT NULL THEN 'active'
    WHEN d.loop_days > 0 THEN 'active'
    ELSE 'completed'
  END,
  next_followup_at = CASE
    WHEN d.delay_days IS NOT NULL THEN d.initial_sent + (d.delay_days || ' days')::interval
    WHEN d.loop_days > 0 THEN GREATEST(now(), d.last_sent + (d.loop_days || ' days')::interval)
    ELSE NULL
  END
FROM next_def d
WHERE l.id = d.id
  AND l.followup_status IN ('active', 'sending');

COMMIT;
