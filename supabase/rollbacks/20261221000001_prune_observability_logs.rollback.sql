-- Rollback: observability log pruning (20261221000001_prune_observability_logs.sql)
-- Stops the daily pg_cron job and drops the cleanup function. Rows already
-- deleted are not restored — they are regenerated operational logs (run
-- markers and pg_cron dispatch history), not user or business data.

SELECT cron.unschedule('observability-prune-daily')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'observability-prune-daily');

DROP FUNCTION IF EXISTS public.prune_observability_logs();
