import type { DatabaseSync } from 'node:sqlite'
import { revision, type Revision } from '@faber/artifacts'

export function insertRevision(db: DatabaseSync, value: Revision) {
  const { revisionId, artifactId, runId, version, kind, content, createdAt, citations } = revision.parse(value)
  db.prepare(`INSERT INTO revisions (revisionId, artifactId, runId, version, kind, content, createdAt, citations)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(revisionId, artifactId, runId, version, kind, content, createdAt, citations ? JSON.stringify(citations) : null)
}

export function readRevisions(db: DatabaseSync, artifactId: string) {
  return db.prepare('SELECT * FROM revisions WHERE artifactId = ? ORDER BY version')
    .all(artifactId).map(row => revision.parse({...row, citations:row.citations ? JSON.parse(String(row.citations)):undefined}))
}
