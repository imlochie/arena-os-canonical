ALTER TABLE "remix_clips"
  ADD COLUMN IF NOT EXISTS "pitch_shift_semitones" integer;
