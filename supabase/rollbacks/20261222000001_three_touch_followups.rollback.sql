-- Rollback: follow-up ladder -> day 3, 10, 21, 45 + 6-month loop
-- Restores the trigger from 20261216000002, rewrites sequences back to the
-- four steps, and reschedules active leads onto the old timeline. The loop
-- column and advance_lead_followup() are left untouched.
--
-- COUPLED CODE — the worker generates copy for 3/7/14; after rolling back the
-- database ladder the copy still works, but the send schedule reverts to the
-- older cadence. Re-run the forward migration or redeploy matching code.
BEGIN;

-- ── 1. Restore the four-step default from 20261216000002 ────
CREATE OR REPLACE FUNCTION public.create_default_follow_ups()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  IF NEW.followups_enabled = true OR NEW.followups_enabled IS NULL THEN
    INSERT INTO public.follow_up_sequences (user_id, campaign_id, step_number, delay_days, active)
    VALUES
      (NEW.user_id, NEW.id, 2, 3, true),
      (NEW.user_id, NEW.id, 3, 10, true),
      (NEW.user_id, NEW.id, 4, 21, true),
      (NEW.user_id, NEW.id, 5, 45, true);
  END IF;
  RETURN NEW;
END;
$function$;

-- ── 2. Rewrite EXISTING enabled campaigns back to 3/10/21/45 ──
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

-- ── 3. Reschedule active leads onto the old timeline ────────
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
