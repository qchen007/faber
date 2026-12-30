import type { DatabaseSync } from 'node:sqlite'

export const revisionSchema = `
  CREATE TABLE IF NOT EXISTS revisions (
    revisionId TEXT PRIMARY KEY,
    artifactId TEXT NOT NULL,
    runId TEXT NOT NULL REFERENCES runs(runId),
    version INTEGER NOT NULL CHECK (version > 0),
    kind TEXT NOT NULL CHECK (kind IN ('skill', 'plugin', 'document')),
    content TEXT NOT NULL,
    citations TEXT,
    createdAt INTEGER NOT NULL,
    UNIQUE (artifactId, version)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS initial_revision_by_run ON revisions(runId) WHERE version = 1;
`

export function migrateDocuments(db: DatabaseSync) {
  if (
    db
      .prepare('PRAGMA table_info(revisions)')
      .all()
      .some((row) => row.name === 'citations')
  )
    return
  // The old CHECK constraint cannot be extended with ALTER COLUMN.
  db.exec('DROP INDEX IF EXISTS initial_revision_by_run; ALTER TABLE revisions RENAME TO legacy_revisions')
  db.exec(revisionSchema)
  db.exec(`INSERT INTO revisions (revisionId,artifactId,runId,version,kind,content,createdAt)
    SELECT revisionId,artifactId,runId,version,kind,content,createdAt FROM legacy_revisions;
    DROP TABLE legacy_revisions;`)
}
