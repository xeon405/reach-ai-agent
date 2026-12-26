-- Rollback for 20261226000001_claire_autoreply_cleanup.sql
--
-- Restores the exact pre-cleanup rows so the forward migration can be reversed
-- in an emergency. WARNING: this re-applies the known-false reply flags,
-- classification and alerts that the forward migration removed; use only to
-- return the database to its exact prior state, never as normal operation.
--
-- Guards: only reverses if the lead is still in the cleaned state and no newer
-- classification exists for this lead. No explicit BEGIN/COMMIT so
-- scripts/dryrun-sql.mjs can wrap and roll it back.
-- ============================================================

-- ── 1. Restore lead to the pre-cleanup replied/cancelled state ──
UPDATE public.leads l
SET status = 'replied',
    lifecycle = 'REPLIED',
    followup_status = 'cancelled',
    followup_step = 5,
    next_followup_at = NULL
WHERE l.id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND l.user_id = '78662984-8a17-4b19-a561-a86d76acefc3'
  AND l.status = 'emailed'
  AND l.lifecycle = 'CONTACTED'
  AND l.followup_status = 'active'
  AND l.followup_step = 5
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = l.id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 2. Restore false reply flags/pointers ────────────────────
UPDATE public.emails_sent e
SET replied = true,
    reply_sentiment = CASE e.id
      WHEN '92e645f8-a300-4df7-85b2-348c65ab4e25' THEN 'NOT_INTERESTED'
      ELSE NULL
    END,
    last_lead_msg_at = CASE e.id
      WHEN '92e645f8-a300-4df7-85b2-348c65ab4e25' THEN '2026-12-25 09:05:14+00'::timestamptz
      WHEN '11fe6723-a67c-422d-a736-e4a2eb328807' THEN '2026-12-25 09:05:14+00'::timestamptz
      ELSE NULL
    END
WHERE e.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND e.user_id = '78662984-8a17-4b19-a561-a86d76acefc3'
  AND e.id IN (
    '08b6e10b-5975-4e3f-9931-5141b1fdf297',
    '92e645f8-a300-4df7-85b2-348c65ab4e25',
    '11fe6723-a67c-422d-a736-e4a2eb328807'
  )
  AND e.replied = false
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = e.lead_id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 3. Restore the original classification row 131 ─────────
UPDATE public.ai_classifications c
SET sentiment = 'NOT_INTERESTED',
    requires_human = true,
    suggested_action = 'handoff'
WHERE c.id = 131
  AND c.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND c.message_id = '1a2ac72879902700'
  AND c.intent = 'autoresponder'
  AND c.suggested_action = 'do_nothing'
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications newer
    WHERE newer.lead_id = c.lead_id
      AND newer.id <> c.id
      AND newer.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 4. Restore audit 352525 payload sentiment ───────────────
UPDATE public.audit_events a
SET payload = a.payload || jsonb_build_object('sentiment', 'NOT_INTERESTED')
WHERE a.id = 352525
  AND a.lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
  AND a.event = 'ai.classified'
  AND a.payload->>'sentiment' = 'MAYBE'
  AND NOT EXISTS (
    SELECT 1
    FROM public.ai_classifications c
    WHERE c.lead_id = a.lead_id
      AND c.created_at > '2026-12-25 09:05:20.749694+00'
  );

-- ── 5. Re-create the three deleted email.replied audits ─────
INSERT INTO public.audit_events
  (id, user_id, lead_id, campaign_id, event, payload, created_at)
OVERRIDING SYSTEM VALUE
VALUES
  (352524, '78662984-8a17-4b19-a561-a86d76acefc3', '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e', '283057a2-60aa-4b60-be69-c65c523f9be6', 'email.replied', '{"email_row": "92e645f8-a300-4df7-85b2-348c65ab4e25"}'::jsonb, '2026-12-25 09:05:18.955884+00'),
  (352528, '78662984-8a17-4b19-a561-a86d76acefc3', '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e', '283057a2-60aa-4b60-be69-c65c523f9be6', 'email.replied', '{"email_row": "08b6e10b-5975-4e3f-9931-5141b1fdf297"}'::jsonb, '2026-12-25 09:05:37.969689+00'),
  (352531, '78662984-8a17-4b19-a561-a86d76acefc3', '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e', '283057a2-60aa-4b60-be69-c65c523f9be6', 'email.replied', '{"email_row": "11fe6723-a67c-422d-a736-e4a2eb328807"}'::jsonb, '2026-12-25 09:06:07.442899+00')
ON CONFLICT (id) DO NOTHING;

-- ── 6. Re-create the three deleted alerts ───────────────────
INSERT INTO public.owner_alerts
  (id, user_id, lead_id, kind, title, body, priority, read, created_at)
OVERRIDING SYSTEM VALUE
VALUES
  (532, '78662984-8a17-4b19-a561-a86d76acefc3', '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e', 'first_reply', '😴 Maybe later — Claire Gray', E'I am currently out of the office on annual leave.\r\nI will respond on my return.\n\nBecause: automatic out-of-office reply', 'normal', true, '2026-12-25 09:05:21.15635+00'),
  (533, '78662984-8a17-4b19-a561-a86d76acefc3', '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e', 'review', '🤖 Autoresponder detected: Claire Gray', 'Automatic reply: recruiter followups', 'normal', true, '2026-12-25 09:05:46.373429+00'),
  (534, '78662984-8a17-4b19-a561-a86d76acefc3', '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e', 'review', '🤖 Autoresponder detected: Claire Gray', 'Automatic reply: recruiter followups', 'normal', true, '2026-12-25 09:06:47.526134+00')
ON CONFLICT (id) DO NOTHING;
