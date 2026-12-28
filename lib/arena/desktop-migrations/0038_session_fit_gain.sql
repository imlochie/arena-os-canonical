-- Preserve the accepted relative Fit trim independently of the role fader.
-- A legacy selection did not record an exact audible trim; leave it null.
ALTER TABLE "wy_listen_session_swaps"
  ADD COLUMN IF NOT EXISTS "fitted_gain" double precision;
