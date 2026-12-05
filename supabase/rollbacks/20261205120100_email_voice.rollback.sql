-- Rollback for 20261205120100_email_voice.sql
--
-- Drops the column and any samples stored in it. The writer falls back to its
-- existing voice examples when the column is absent, so no code deploy is
-- required to reverse this.

BEGIN;

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS email_voice;

COMMIT;
