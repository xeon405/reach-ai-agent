-- ============================================================
-- Two-touch follow-up default: day 3 and day 10
-- ============================================================
-- Four follow-ups (day 3, 7, 14, 21) spend four of every five sends on leads
-- that have already been contacted. On a consumer Gmail capped around 35/day,
-- that is 9 new businesses a day. Two touches raise it to 11 (+28%) while
-- keeping the one follow-up that reliably earns replies.
--
-- Scope matches the previous rewrite (20260912120000):
--   * NEW campaigns inherit the two-step default from the trigger;
--   * EXISTING enabled campaigns are rewritten to the same default;
--   * active leads are rescheduled onto the new timeline;
--   * any lead whose next step no longer exists is completed.
--
-- delay_days remains CUMULATIVE from the initial email, same as the engine.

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
      (NEW.user_id, NEW.id, 2, 3, true),   -- +3 days
      (NEW.user_id, NEW.id, 3, 10, true);  -- +10 days
  END IF;
  RETURN NEW;
END;
$function$;

-- ── 2. Rewrite EXISTING enabled campaigns to the same default ──
-- The schedule stays a single source of truth. Campaigns with follow-ups
-- switched off keep no rows, exactly as before.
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
  (3, 10)
) AS v(step_number, delay_days)
WHERE c.followups_enabled IS DISTINCT FROM false;

-- ── 3. Re-schedule active leads onto the new timeline ───────
-- A lead waiting on step 4 or 5 no longer has a next step, so it completes
-- instead of sitting active with a date that will never resolve.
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
    ) AS initial_sent
  FROM public.leads l
  WHERE l.followup_status IN ('active', 'sending')
),
next_def AS (
  SELECT
    s.id,
    s.next_step,
    s.initial_sent,
    f.delay_days
  FROM schedule s
  LEFT JOIN public.follow_up_sequences f
    ON f.campaign_id = s.campaign_id
   AND f.step_number = s.next_step
   AND f.active = true
)
UPDATE public.leads l
SET
  followup_status = CASE WHEN d.delay_days IS NULL THEN 'completed' ELSE 'active' END,
  next_followup_at = CASE
    WHEN d.delay_days IS NULL THEN NULL
    ELSE d.initial_sent + (d.delay_days || ' days')::interval
  END
FROM next_def d
WHERE l.id = d.id
  AND l.followup_status IN ('active', 'sending');

COMMIT;
