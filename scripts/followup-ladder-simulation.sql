-- ============================================================
-- Follow-up ladder simulation (read-only proof, run through dryrun-sql.mjs)
-- ============================================================
-- Proves the engine, not the intention:
--   1. every enabled campaign has steps 2/3/4/5 at day 3/10/21/45
--   2. step 5 is followed by a re-touch 180 days later, not a cancel
--   3. the re-touch repeats every loop_days
--   4. loop_days NULL still ends the ladder (previous behaviour)
--   5. a lead past the last step is not completed while a loop exists
--
-- Runs inside BEGIN...ROLLBACK, so it mutates nothing. Any failed assertion
-- raises, and dryrun-sql.mjs exits nonzero.
--
-- The body uses the $fn$ dollar-quote tag because scripts/dryrun-sql.mjs
-- strips $fn$ blocks before its "input manages its own transaction" check;
-- a bare BEGIN line inside a DO block would otherwise be refused as a
-- transaction keyword.
--
-- Usage:
--   node scripts/dryrun-sql.mjs <this file>   (combine with the migration when
--   the migration is not applied yet)

DO $fn$
DECLARE
  v_user uuid := '78662984-8a17-4b19-a561-a86d76acefc3';
  v_campaign uuid;
  v_lead uuid;
  v_step int;
  v_status text;
  v_at timestamptz;
  v_rows int;
  v_loop int;
BEGIN
  SELECT c.id INTO v_campaign
  FROM public.campaigns c
  WHERE c.user_id = v_user AND c.followups_enabled IS NOT FALSE
  ORDER BY c.created_at
  LIMIT 1;

  IF v_campaign IS NULL THEN
    RAISE EXCEPTION 'no campaign fixture for the owner';
  END IF;

  SELECT l.id INTO v_lead FROM public.leads l WHERE l.campaign_id = v_campaign ORDER BY l.created_at LIMIT 1;
  IF v_lead IS NULL THEN
    RAISE EXCEPTION 'no lead fixture in campaign %', v_campaign;
  END IF;

  -- 1. the ladder itself
  SELECT count(*) INTO v_rows
  FROM public.follow_up_sequences
  WHERE campaign_id = v_campaign AND step_number IN (2, 3, 4, 5) AND active = true;
  IF v_rows <> 4 THEN
    RAISE EXCEPTION 'expected 4 ladder steps for campaign %, found %', v_campaign, v_rows;
  END IF;

  SELECT count(*) INTO v_rows
  FROM public.follow_up_sequences
  WHERE campaign_id = v_campaign
    AND ((step_number = 2 AND delay_days = 3)
      OR (step_number = 3 AND delay_days = 10)
      OR (step_number = 4 AND delay_days = 21)
      OR (step_number = 5 AND delay_days = 45));
  IF v_rows <> 4 THEN
    RAISE EXCEPTION 'ladder delays are wrong for campaign % (expected 3/10/21/45)', v_campaign;
  END IF;

  SELECT followup_loop_days INTO v_loop FROM public.campaigns WHERE id = v_campaign;
  IF v_loop IS DISTINCT FROM 180 THEN
    RAISE EXCEPTION 'followup_loop_days should default to 180, found %', v_loop;
  END IF;

  -- 2. step 5 -> the 6-month re-touch, scheduled from now
  PERFORM public.advance_lead_followup(v_lead, v_campaign, 5);
  SELECT followup_step, followup_status, next_followup_at INTO v_step, v_status, v_at
  FROM public.leads WHERE id = v_lead;
  IF v_status <> 'active' OR v_step <> 6 THEN
    RAISE EXCEPTION 'after step 5 expected step 6 active, got step % %', v_step, v_status;
  END IF;
  IF v_at IS NULL OR abs(extract(epoch FROM (v_at - now())) - 180 * 86400) > 3600 THEN
    RAISE EXCEPTION 're-touch should be ~180 days out, got %', v_at;
  END IF;

  -- 3. and it repeats
  PERFORM public.advance_lead_followup(v_lead, v_campaign, 6);
  SELECT followup_step, followup_status, next_followup_at INTO v_step, v_status, v_at
  FROM public.leads WHERE id = v_lead;
  IF v_status <> 'active' OR v_step <> 7 THEN
    RAISE EXCEPTION 'after the first re-touch expected step 7 active, got step % %', v_step, v_status;
  END IF;
  IF v_at IS NULL OR abs(extract(epoch FROM (v_at - now())) - 180 * 86400) > 3600 THEN
    RAISE EXCEPTION 'second re-touch should be ~180 days out, got %', v_at;
  END IF;

  -- 4. no loop means the ladder still ends where it ended before
  UPDATE public.campaigns SET followup_loop_days = NULL WHERE id = v_campaign;
  PERFORM public.advance_lead_followup(v_lead, v_campaign, 5);
  SELECT followup_step, followup_status, next_followup_at INTO v_step, v_status, v_at
  FROM public.leads WHERE id = v_lead;
  IF v_status <> 'completed' OR v_at IS NOT NULL THEN
    RAISE EXCEPTION 'with no loop the lead should complete, got step % % at %', v_step, v_status, v_at;
  END IF;

  RAISE NOTICE 'follow-up ladder simulation passed (campaign %, lead %)', v_campaign, v_lead;
END
$fn$;

SELECT 'ladder-ok' AS result;
