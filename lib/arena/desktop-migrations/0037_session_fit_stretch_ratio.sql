-- An accepted Fit uses output-duration / source-duration, on the lead clock.
-- Existing selections cannot retroactively prove their rate; leave them null.
ALTER TABLE "wy_listen_session_swaps"
  ADD COLUMN IF NOT EXISTS "fitted_stretch_ratio" double precision;
