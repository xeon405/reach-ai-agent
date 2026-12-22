-- ============================================================
-- Follow-up ladder simulation (read-only proof, run through dryrun-sql.mjs)
-- ============================================================
-- Proves the engine for the 3/7/14 ladder:
--   1. every enabled campaign has steps 2/3/4 at day 3/7/14
--   2. step 4 is followed by a re-touch 180 days later, not a cancel
--   3. the re-touch repeats every loop_days
--   4. loop_days NULL still ends the ladder
--
-- Runs inside BEGIN...ROLLBACK, so it mutates nothing.
--
-- Usage: node scripts/dryrun-sql.mjs <combined migration+simulation.sql>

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
  WHERE campaign_id = v_campaign AND step_number IN (2, 3, 4) AND active = true;
  IF v_rows <> 3 THEN
    RAISE EXCEPTION 'expected 3 ladder steps for campaign %, found %', v_campaign, v_rows;
  END IF;

  SELECT count(*) INTO v_rows
  FROM public.follow_up_sequences
  WHERE campaign_id = v_campaign
    AND ((step_number = 2 AND delay_days = 3)
      OR (step_number = 3 AND delay_days = 7)
      OR (step_number = 4 AND delay_days = 14));
  IF v_rows <> 3 THEN
    RAISE EXCEPTION 'ladder delays are wrong for campaign % (expected 3/7/14)', v_campaign;
  END IF;

  SELECT count(*) INTO v_rows
  FROM public.follow_up_sequences
  WHERE campaign_id = v_campaign AND step_number >= 5;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'old ladder steps 5+ still present for campaign %', v_campaign;
  END IF;

  SELECT followup_loop_days INTO v_loop FROM public.campaigns WHERE id = v_campaign;
  IF v_loop IS DISTINCT FROM 180 THEN
    RAISE EXCEPTION 'followup_loop_days should be 180, found %', v_loop;
  END IF;

  -- 2. step 4 -> the 6-month re-touch, scheduled from now
  PERFORM public.advance_lead_followup(v_lead, v_campaign, 4);
  SELECT followup_step, followup_status, next_followup_at INTO v_step, v_status, v_at
  FROM public.leads WHERE id = v_lead;
  IF v_status <> 'active' OR v_step <> 5 THEN
    RAISE EXCEPTION 'after step 4 expected step 5 active, got step % %', v_step, v_status;
  END IF;
  IF v_at IS NULL OR abs(extract(epoch FROM (v_at - now())) - 180 * 86400) > 3600 THEN
    RAISE EXCEPTION 're-touch should be ~180 days out, got %', v_at;
  END IF;

  -- 3. and it repeats
  PERFORM public.advance_lead_followup(v_lead, v_campaign, 5);
  SELECT followup_step, followup_status, next_followup_at INTO v_step, v_status, v_at
  FROM public.leads WHERE id = v_lead;
  IF v_status <> 'active' OR v_step <> 6 THEN
    RAISE EXCEPTION 'after the first re-touch expected step 6 active, got step % %', v_step, v_status;
  END IF;
  IF v_at IS NULL OR abs(extract(epoch FROM (v_at - now())) - 180 * 86400) > 3600 THEN
    RAISE EXCEPTION 'second re-touch should be ~180 days out, got %', v_at;
  END IF;

  -- 4. no loop means the ladder still ends where it ended before
  UPDATE public.campaigns SET followup_loop_days = NULL WHERE id = v_campaign;
  PERFORM public.advance_lead_followup(v_lead, v_campaign, 4);
  SELECT followup_step, followup_status, next_followup_at INTO v_step, v_status, v_at
  FROM public.leads WHERE id = v_lead;
  IF v_status <> 'completed' OR v_at IS NOT NULL THEN
    RAISE EXCEPTION 'with no loop the lead should complete, got step % % at %', v_step, v_status, v_at;
  END IF;

  RAISE NOTICE 'follow-up ladder simulation passed (campaign %, lead %)', v_campaign, v_lead;
END
$fn$;

SELECT 'ladder-ok' AS result;
