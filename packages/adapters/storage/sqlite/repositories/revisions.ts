import type { DatabaseSync } from 'node:sqlite'
import { revision, type Revision } from '@faber/artifacts'

export function insertRevision(db: DatabaseSync, value: Revision) {
  const { revisionId, artifactId, runId, version, kind, content, createdAt } = revision.parse(value)
  db.prepare(`INSERT INTO revisions (revisionId, artifactId, runId, version, kind, content, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(revisionId, artifactId, runId, version, kind, content, createdAt)
}

export function readRevisions(db: DatabaseSync, artifactId: string) {
  return db.prepare('SELECT * FROM revisions WHERE artifactId = ? ORDER BY version')
    .all(artifactId).map(row => revision.parse(row))
}
