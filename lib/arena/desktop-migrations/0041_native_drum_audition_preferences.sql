CREATE TABLE IF NOT EXISTS native_drum_audition_preferences (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL,
 project_id uuid NOT NULL REFERENCES wy_projects(id) ON DELETE CASCADE,
 native_source_id uuid NOT NULL REFERENCES source_assets(id) ON DELETE CASCADE,
 donor_source_id uuid NOT NULL REFERENCES source_assets(id) ON DELETE CASCADE,
 native_job_id uuid NOT NULL REFERENCES processing_jobs(id) ON DELETE CASCADE,
 donor_job_id uuid NOT NULL REFERENCES processing_jobs(id) ON DELETE CASCADE,
 bank_fingerprint text NOT NULL CHECK (bank_fingerprint ~ '^[a-f0-9]{64}$'),
 context_digest text NOT NULL CHECK (context_digest ~ '^[a-f0-9]{64}$'),
 plan_fingerprint text NOT NULL CHECK (plan_fingerprint ~ '^[a-f0-9]{64}$'),
 duration_frames integer NOT NULL CHECK (duration_frames > 0),
 preference text NOT NULL CHECK (preference IN ('fits','does-not-fit')),
 reason text CHECK (reason IN ('timing-pocket','texture','section','other')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS native_drum_audition_preferences_scope_unique ON native_drum_audition_preferences(owner_id,project_id,context_digest,plan_fingerprint);
CREATE INDEX IF NOT EXISTS native_drum_audition_preferences_owner_project_idx ON native_drum_audition_preferences(owner_id,project_id);
