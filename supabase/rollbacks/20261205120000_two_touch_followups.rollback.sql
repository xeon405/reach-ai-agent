-- Rollback for 20261205120000_two_touch_followups.sql
--
-- Restores the four-touch default (day 3, 7, 14, 21), rewrites enabled
-- campaigns, and puts active leads back on the old timeline. Leads completed
-- by the forward migration stay completed: their next step no longer exists in
-- the two-touch schedule, and re-opening them would send a touch the owner was
-- told had finished.

BEGIN;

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
      (NEW.user_id, NEW.id, 3, 7, true),
      (NEW.user_id, NEW.id, 4, 14, true),
      (NEW.user_id, NEW.id, 5, 21, true);
  END IF;
  RETURN NEW;
END;
$function$;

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
  (4, 14),
  (5, 21)
) AS v(step_number, delay_days)
WHERE c.followups_enabled IS DISTINCT FROM false;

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
  WHERE l.followup_status = 'active'
),
next_def AS (
  SELECT
    s.id,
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
  AND l.followup_status = 'active';

COMMIT;
