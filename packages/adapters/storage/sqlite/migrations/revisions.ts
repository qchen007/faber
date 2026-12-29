// Additive migration. Existing runs keep their original text and need no backfill.
export const revisionSchema = `
  CREATE TABLE IF NOT EXISTS revisions (
    revisionId TEXT PRIMARY KEY,
    artifactId TEXT NOT NULL,
    runId TEXT NOT NULL REFERENCES runs(runId),
    version INTEGER NOT NULL CHECK (version > 0),
    kind TEXT NOT NULL CHECK (kind IN ('skill', 'plugin')),
    content TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    UNIQUE (artifactId, version)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS initial_revision_by_run ON revisions(runId) WHERE version = 1;
`
