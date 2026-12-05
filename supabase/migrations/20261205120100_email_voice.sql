-- ============================================================
-- profiles.email_voice — the sender's own words for cold email
-- ============================================================
-- `communication_style` is product knowledge for the support agent ("what
-- should OutshipAi communicate?"). It is not a voice sample, and feeding it to
-- the cold-email writer injected a pitch and a URL into every prompt.
--
-- This column is separate on purpose: a few sentences the owner would actually
-- write to a prospect. The writer imitates the rhythm and vocabulary, never the
-- sentences. NULL means no change to the writer's current behaviour.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_voice text;

COMMENT ON COLUMN public.profiles.email_voice IS
  'Owner-supplied voice sample for cold email. Imitated, never copied. Separate from communication_style, which is product knowledge for support.';
