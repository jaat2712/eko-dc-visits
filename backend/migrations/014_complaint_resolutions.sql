-- Admin-set resolution status for CSP complaints (013_csp_complaints.sql).
-- Append-only like the other history tables: each click adds a new row,
-- never updates one in place, so a complaint's status history is never lost.
-- The current status is the latest row (by resolved_at) per complaint_id.
CREATE TABLE IF NOT EXISTS csp_complaint_resolutions (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  complaint_id uuid NOT NULL REFERENCES csp_complaints (id),
  status text NOT NULL CHECK (status IN ('RESOLVED', 'NOT_RESOLVED')),
  note text,
  resolved_by_user_id uuid NOT NULL REFERENCES users (id),
  resolved_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS csp_complaint_resolutions_complaint_idx
  ON csp_complaint_resolutions (tenant_id, complaint_id, resolved_at DESC);
