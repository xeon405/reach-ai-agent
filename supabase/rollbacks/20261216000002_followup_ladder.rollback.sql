-- Rollback: follow-up ladder -> two touches (day 3, day 10)
-- Restores the trigger and engine from 20261205120000, drops the loop column,
-- and rewrites sequences back to two steps. Leads already past step 3 are
-- completed, exactly as that migration did for step 4/5.
--
-- COUPLED CODE — redeploy send-worker (and any other function importing
-- _shared/business-context.ts or _shared/fact-writer.ts) with the reverted
-- source. The worker reads followup_loop_days in a query that tolerates the
-- column's absence, so it will simply stop re-touching; it will not crash.
BEGIN;

ALTER TABLE public.campaigns DROP COLUMN IF EXISTS followup_loop_days;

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
      (NEW.user_id, NEW.id, 3, 10, true);
  END IF;
  RETURN NEW;
END;
$function$;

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
    UPDATE public.leads SET
      followup_step = p_current_step,
      followup_status = 'completed',
      next_followup_at = NULL
    WHERE id = p_lead_id;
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

DELETE FROM public.follow_up_sequences;

INSERT INTO public.follow_up_sequences (user_id, campaign_id, step_number, delay_days, active)
SELECT c.user_id, c.id, v.step_number, v.delay_days, true
FROM public.campaigns c
CROSS JOIN (VALUES (2, 3), (3, 10)) AS v(step_number, delay_days)
WHERE c.followups_enabled IS DISTINCT FROM false;

WITH schedule AS (
  SELECT l.id, l.followup_step + 1 AS next_step, l.campaign_id,
         COALESCE((SELECT e.sent_at FROM public.emails_sent e
                    WHERE e.lead_id = l.id AND e.campaign_id = l.campaign_id
                      AND e.sequence = 1 LIMIT 1), now()) AS initial_sent
  FROM public.leads l WHERE l.followup_status IN ('active', 'sending')
), next_def AS (
  SELECT s.id, s.initial_sent, f.delay_days
  FROM schedule s
  LEFT JOIN public.follow_up_sequences f
    ON f.campaign_id = s.campaign_id AND f.step_number = s.next_step AND f.active = true
)
UPDATE public.leads l
SET followup_status = CASE WHEN d.delay_days IS NULL THEN 'completed' ELSE 'active' END,
    next_followup_at = CASE WHEN d.delay_days IS NULL THEN NULL
                            ELSE d.initial_sent + (d.delay_days || ' days')::interval END
FROM next_def d
WHERE l.id = d.id AND l.followup_status IN ('active', 'sending');

COMMIT;
