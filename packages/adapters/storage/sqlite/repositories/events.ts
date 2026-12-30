import type { DatabaseSync } from 'node:sqlite'
import { runEvent, type RunEvent } from '@faber/runtime/events'

export function appendEvent(db: DatabaseSync, event: RunEvent) {
  db.prepare('INSERT INTO events (runId, sequence, status, updatedAt) VALUES (?, ?, ?, ?)')
    .run(event.runId, event.sequence, event.status, event.updatedAt)
}

export function readEvents(db: DatabaseSync, runId: string, after: number) {
  return db.prepare('SELECT e.*, s.progress FROM events e LEFT JOIN agent_steps s USING(runId,sequence) WHERE e.runId = ? AND e.sequence > ? ORDER BY e.sequence')
    .all(runId, after).map(row => runEvent.parse({ ...row, progress: row.progress ? JSON.parse(String(row.progress)) : undefined }))
}
