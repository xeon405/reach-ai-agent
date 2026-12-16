-- ============================================================
-- Owner-written selling points
-- ============================================================
-- The writer had "what we sell" (offer) and "what problem we solve" as two
-- prose blobs, and filled the rest with generic lines. The owner asked for a
-- short list of points every email should make, so the pitch has a spine that
-- comes from them rather than from the model.
--
-- Stored as newline-separated text (one point per line, max 5 read by the
-- writer) so the Settings textarea round-trips without a JSON shape.

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS selling_points text;

COMMENT ON COLUMN public.profiles.selling_points IS
  'Owner-written points (one per line). The cold-email writer may use at most two per email and must not invent beyond them.';

COMMIT;
