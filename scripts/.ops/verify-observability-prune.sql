-- Post-rollback read-only check for 20261221000001_prune_observability_logs.sql:
-- shows how many rows the cleanup would remove, and proves the function and
-- cron job did NOT persist after the dry-run rollback.
SELECT
  (SELECT count(*) FROM cron.job_run_details
    WHERE start_time < now() - interval '3 days') AS run_details_deletable,
  (SELECT count(*) FROM public.audit_events
    WHERE created_at < now() - interval '7 days'
      AND event IN (
        'inbox.run', 'push.drain.run', 'cost.sweep.run',
        'ai.metering.reconcile_send_gap', 'send.worker.run', 'health.run',
        'learning.fold', 'warm.run'
      )) AS audit_events_deletable,
  (SELECT count(*) FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'prune_observability_logs') AS fn_after_rollback,
  (SELECT count(*) FROM cron.job
    WHERE jobname = 'observability-prune-daily') AS cron_job_after_rollback;
