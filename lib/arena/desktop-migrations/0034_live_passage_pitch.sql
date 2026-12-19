-- Null leaves existing deck and key matching behaviour untouched.
ALTER TABLE "wy_listen_session_swaps"
  ADD COLUMN IF NOT EXISTS "passage_shift" integer;
