-- Rollback for 20261201000002_free_tier_15_100.sql
--
-- Restores the free row to 10/day and 50 lifetime. Data only: any free user
-- who has already sent more than 50 emails keeps their sent history, but
-- reserve_send_slot will refuse further sends until they upgrade. That is the
-- pre-migration behaviour, so this is a clean reversal.

BEGIN;

UPDATE public.plan_limits
   SET daily_emails    = 10,
       lifetime_emails = 50
 WHERE plan = 'free';

COMMIT;
