import type { DatabaseSync } from 'node:sqlite'
import { runEvent, type RunEvent } from '@faber/runtime/events'

export function appendEvent(db: DatabaseSync, event: RunEvent) {
  db.prepare('INSERT INTO events (runId, sequence, status, updatedAt) VALUES (?, ?, ?, ?)')
    .run(event.runId, event.sequence, event.status, event.updatedAt)
}

export function readEvents(db: DatabaseSync, runId: string, after: number) {
  return db.prepare('SELECT * FROM events WHERE runId = ? AND sequence > ? ORDER BY sequence')
    .all(runId, after).map(row => runEvent.parse(row))
}
