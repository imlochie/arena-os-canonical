CREATE TABLE IF NOT EXISTS vocal_draft_preferences (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL,
 project_id uuid NOT NULL REFERENCES wy_projects(id) ON DELETE CASCADE,
 remix_session_id uuid NOT NULL REFERENCES remix_sessions(id) ON DELETE CASCADE,
 remix_version_id uuid NOT NULL REFERENCES remix_versions(id) ON DELETE CASCADE,
 arrangement_version integer NOT NULL CHECK (arrangement_version >= 1),
 clip_id uuid NOT NULL,
 source_asset_id uuid NOT NULL REFERENCES source_assets(id) ON DELETE CASCADE,
 stem_asset_id uuid NOT NULL REFERENCES stem_assets(id) ON DELETE CASCADE,
 source_checksum_sha256 text NOT NULL,
 stem_checksum_sha256 text NOT NULL,
 proposal_fingerprint text NOT NULL,
 original_map_sha256 text NOT NULL,
 candidate_map_sha256 text NOT NULL,
 old_start_ms integer NOT NULL CHECK (old_start_ms >= 0),
 new_start_ms integer NOT NULL CHECK (new_start_ms >= 0),
 duration_ms integer NOT NULL CHECK (duration_ms > 0),
 audition_start_ms integer NOT NULL CHECK (audition_start_ms >= 0),
 preference text NOT NULL CHECK (preference IN ('original','offset','neither')),
 reason text CHECK (reason IN ('timing-pocket','breathing-phrasing','ending','other')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vocal_draft_preferences_scope_unique ON vocal_draft_preferences(owner_id,remix_session_id,proposal_fingerprint,audition_start_ms);
CREATE INDEX IF NOT EXISTS vocal_draft_preferences_owner_remix_idx ON vocal_draft_preferences(owner_id,remix_session_id);
