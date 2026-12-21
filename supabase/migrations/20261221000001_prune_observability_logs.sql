-- ============================================================
-- Prune observability logs — keep the free-tier database small
-- ============================================================
-- Two append-only operational logs were ~92% of database size:
--   * cron.job_run_details  (~201 MB; the 1-minute jobs add ~2,880 rows/day)
--   * audit_events run markers (~125 MB; inbox.run + push.drain.run alone are
--     ~2,876 rows/day, plus cost.sweep.run every 5 minutes)
--
-- health-check only reads the LATEST marker per job (health_cron_evidence),
-- so keeping 7 days of run markers and 3 days of pg_cron dispatch history is
-- far more than its probes need. The user activity feed excludes run markers.
-- Business events (email.sent, replies, leads, campaigns …) are never touched.
--
-- Runs daily at 03:20 UTC via pg_cron. No BEGIN/COMMIT here: the dry-run
-- validator wraps this file in BEGIN…ROLLBACK (scripts/dryrun-sql.mjs).

CREATE OR REPLACE FUNCTION public.prune_observability_logs()
RETURNS TABLE(run_details_deleted bigint, audit_events_deleted bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $fn$
DECLARE
  v_runs bigint := 0;
  v_events bigint := 0;
BEGIN
  DELETE FROM cron.job_run_details
   WHERE start_time < now() - interval '3 days';
  GET DIAGNOSTICS v_runs = ROW_COUNT;

  DELETE FROM public.audit_events
   WHERE created_at < now() - interval '7 days'
     AND event IN (
       'inbox.run',
       'push.drain.run',
       'cost.sweep.run',
       'ai.metering.reconcile_send_gap',
       'send.worker.run',
       'health.run',
       'learning.fold',
       'warm.run'
     );
  GET DIAGNOSTICS v_events = ROW_COUNT;

  RETURN QUERY SELECT v_runs, v_events;
END;
$fn$;

REVOKE ALL ON FUNCTION public.prune_observability_logs() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prune_observability_logs() FROM anon;
REVOKE ALL ON FUNCTION public.prune_observability_logs() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.prune_observability_logs() TO service_role;

COMMENT ON FUNCTION public.prune_observability_logs() IS
  'Daily cleanup: drops pg_cron dispatch history older than 3 days and high-frequency run-marker audit rows older than 7 days.';

-- Replace any previous schedule with the same name, then schedule daily 03:20 UTC.
SELECT cron.unschedule('observability-prune-daily')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'observability-prune-daily');

SELECT cron.schedule(
  'observability-prune-daily',
  '20 3 * * *',
  $cron$SELECT public.prune_observability_logs();$cron$
);

-- Run once now so the existing bloat is removed at apply time.
SELECT * FROM public.prune_observability_logs();
