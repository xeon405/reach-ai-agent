-- Rollback: owner-written selling points
-- Safe: the column is only read by the writer; dropping it loses the text the
-- owner typed, so export it first if it has been used.
--
-- COUPLED CODE — revert these in the same release, or Settings saves fail with
-- "column profiles.selling_points does not exist":
--   * src/routes/_authenticated/settings.tsx (field + save payload)
--   * src/integrations/supabase/types.ts (profiles Row/Insert/Update)
--   * supabase/functions/_shared/business-context.ts (sellingPoints)
-- The edge functions fail safe without the column (it is never selected, only
-- read off a row), so they do not have to be redeployed first.
BEGIN;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS selling_points;
COMMIT;
