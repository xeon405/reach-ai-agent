-- ============================================================
-- FREE TIER — 15 a day, 100 in total
--
-- Why both numbers move together:
--   * the warm ramp now starts at 15/day (see _shared/sender-health.ts), but
--     a plan's daily_emails is a hard ceiling underneath it. Leaving free at
--     10 would mean the ramp change did nothing for a free user: they would
--     still stop at 10.
--   * lifetime 50 -> 100 because a full sequence is 1 opener + 4 follow-ups
--     per lead, so 25 leads need 125 emails to demonstrate the follow-up
--     engine. At 50 a free user sees the opener and one follow-up.
--
-- Cost, measured from ai_spend_ledger (not estimated):
--   gen_email     $0.00047 per email
--   gen_followup  $0.00039 per email
--   -> 50 extra emails = ~$0.024 per free signup, ~$0.08 at the AI gate's
--      own allowance rate. One Agency sale ($149) covers ~6,200 of them.
--
-- Deliverability: 15/day is still far below Gmail's 500/day ceiling for a
-- consumer mailbox, and the ramp keeps climbing from there. The lifetime cap
-- does not raise the daily rate, so this cannot produce a 100-email burst.
--
-- ROLLBACK: supabase/rollbacks/20261201000002_free_tier_15_100.rollback.sql
-- ============================================================

UPDATE public.plan_limits
   SET daily_emails    = 15,
       lifetime_emails = 100
 WHERE plan = 'free';

-- Verify the row is the only thing that changed.
SELECT plan, daily_emails, leads, campaigns, lifetime_emails
FROM public.plan_limits
ORDER BY array_position(ARRAY['free','starter','growth','agency'], plan);
