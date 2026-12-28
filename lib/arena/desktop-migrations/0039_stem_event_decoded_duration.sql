-- Store the actual checksum-current decoded millisecond bound for local
-- drum/bass evidence. Older analyses have no such measured geometry.
ALTER TABLE "bass_analyses" ADD COLUMN IF NOT EXISTS "decoded_duration_ms" integer;
--> statement-breakpoint
ALTER TABLE "drum_analyses" ADD COLUMN IF NOT EXISTS "decoded_duration_ms" integer;
