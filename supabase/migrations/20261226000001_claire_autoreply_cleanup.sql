-- ============================================================
-- Claire Gray autoreply cleanup — undo false reply attribution
-- ============================================================
-- On 2026-12-25 Gmail message 1a2ac72879902700 ("Automatic reply:
-- recruiter followups") was an out-of-office autoresponse. The old
-- inbox-agent code counted it as a human reply on every rescan:
--   * marked three different emails_sent rows replied (seq 2, 3, 4)
--   * moved the lead to status='replied' / lifecycle='REPLIED' and
--     cancelled the follow-up loop
--   * wrote three false email.replied audits and three alerts
--
-- This one-time data cleanup restores the lead to the same active
-- 6-month re-touch state as its UK campaign peers and neutralizes the
-- OOO classification/audit. Outbound emails and send history stay intact.
--
-- Drift guard: every statement is a no-op if a newer classification for
-- this lead exists (i.e. a real human reply arrived after this OOO).
--
-- Default alert disposition: delete all three stale alerts (ids 532-534).
-- Alternative (owner choice): keep alert 533, one neutral 'review'
-- notice, and delete only 532 + 534.
--
-- Transaction note: no explicit BEGIN/COMMIT so scripts/dryrun-sql.mjs can
-- wrap this file in BEGIN...ROLLBACK. The Management API executes the
-- multi-statement request atomically.
-- ============================================================

-- ── 1. Restore the lead to active follow-up ─────────────────
-- Next touch = last outbound send + 180 days (campaign followup_loop_days).
UPDATE public.leads l
SET status = 'emailed',
    lifecycle = 'CONTACTED',
    followup_status = 'active',
    followup_step = 5,
    next_followup_at = (
      SELECT max(e.sent_at) + interval '180 days'
      FROM public.emails_sent e
      WHERE e.lead_id = l.id
    )
WHERE l.id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND l.user_id = '78662984-8a17-4b19-a561-a86d76acefc3'
  AND l.status = 'replied'
  AND l.lifecycle = 'REPLIED'
  AND l.followup_status = 'cancelled'
  AND l.followup_step = 5
  AND l.next_followup_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = l.id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 2. Clear false reply flags/pointers on the outbound rows ──
-- Seq 1 (32f343b7-...) was never flagged and is untouched.
UPDATE public.emails_sent e
SET replied = false,
    reply_sentiment = null,
    last_lead_msg_at = null
WHERE e.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND e.user_id = '78662984-8a17-4b19-a561-a86d76acefc3'
  AND e.id IN (
    '08b6e10b-5975-4e3f-9931-5141b1fdf297',
    '92e645f8-a300-4df7-85b2-348c65ab4e25',
    '11fe6723-a67c-422d-a736-e4a2eb328807'
  )
  AND e.replied = true
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = e.lead_id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 3. Normalize classification row 131 to neutral OOO ──────
UPDATE public.ai_classifications c
SET sentiment = 'MAYBE',
    requires_human = false,
    suggested_action = 'do_nothing',
    reason = 'automatic out-of-office reply'
WHERE c.id = 131
  AND c.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND c.message_id = '1a2ac72879902700'
  AND c.intent = 'autoresponder'
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications newer
    WHERE newer.lead_id = c.lead_id
      AND newer.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 4. Neutralize the ai.classified audit payload ───────────
UPDATE public.audit_events a
SET payload = a.payload || jsonb_build_object('sentiment', 'MAYBE')
WHERE a.id = 352525
  AND a.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND a.event = 'ai.classified'
  AND a.payload->>'sentiment' = 'NOT_INTERESTED'
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = a.lead_id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 5. Delete the three false email.replied audits ──────────
DELETE FROM public.audit_events a
WHERE a.id IN (352524, 352528, 352531)
  AND a.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND a.event = 'email.replied'
  AND a.payload->>'email_row' IN (
    '08b6e10b-5975-4e3f-9931-5141b1fdf297',
    '92e645f8-a300-4df7-85b2-348c65ab4e25',
    '11fe6723-a67c-422d-a736-e4a2eb328807'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = a.lead_id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 6. Delete the duplicate / false alerts ─────────────────
DELETE FROM public.owner_alerts oa
WHERE oa.id IN (532, 533, 534)
  AND oa.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND oa.user_id = '78662984-8a17-4b19-a561-a86d76acefc3'
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = oa.lead_id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );
