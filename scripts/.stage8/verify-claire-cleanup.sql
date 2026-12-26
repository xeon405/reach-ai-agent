-- Post-rollback proof that the Claire cleanup dry-run left production data
-- byte-identical: lead restored? outbound flags intact? classification/audits
-- and alerts still present? Run via scripts/dryrun-sql.mjs after the forward
-- migration and after the rollback dry-run.
SELECT
  (SELECT jsonb_build_object(
     'status', status, 'lifecycle', lifecycle,
     'followup_status', followup_status, 'followup_step', followup_step,
     'next_followup_at', next_followup_at)
   FROM public.leads
   WHERE id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e') AS lead,
  (SELECT jsonb_agg(jsonb_build_object(
     'seq', sequence, 'replied', replied,
     'reply_sentiment', reply_sentiment, 'last_lead_msg_at', last_lead_msg_at)
     ORDER BY sequence)
   FROM public.emails_sent
   WHERE lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e') AS emails,
  (SELECT jsonb_build_object(
     'sentiment', sentiment, 'requires_human', requires_human,
     'suggested_action', suggested_action)
   FROM public.ai_classifications
   WHERE id = 131) AS classification,
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'event', event, 'sentiment', payload->>'sentiment') ORDER BY id)
   FROM public.audit_events
   WHERE lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e'
     AND id IN (352524, 352525, 352528, 352531)) AS audits,
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'read', read) ORDER BY id)
   FROM public.owner_alerts
   WHERE lead_id = '4b5e63c9-fe94-47e2-ad41-9f812c7c9f9e') AS alerts;
