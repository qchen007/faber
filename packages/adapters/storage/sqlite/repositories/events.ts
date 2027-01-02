import type { DatabaseSync } from 'node:sqlite'
import { runEvent, type RunEvent } from '@faber/runtime/events'
import type { WorkRepository } from './workbench'

export function appendEvent(db: DatabaseSync, event: RunEvent) {
  db.prepare('INSERT INTO events (runId, sequence, status, updatedAt) VALUES (?, ?, ?, ?)').run(
    event.runId,
    event.sequence,
    event.status,
    event.updatedAt,
  )
}

export function readEvents(db: DatabaseSync, runId: string, after: number, work: WorkRepository) {
  const rows = db
    .prepare(`SELECT e.*, s.progress, w.body, o.body AS output FROM events e
    LEFT JOIN agent_steps s USING(runId,sequence) LEFT JOIN execution_steps w USING(runId,sequence)
    LEFT JOIN agent_outputs o USING(runId,sequence)
    WHERE e.runId = ? AND e.sequence > ? ORDER BY e.sequence`)
    .iterate(runId, after)
  return Array.from(rows, (row) =>
    runEvent.parse({
      runId: row.runId,
      sequence: row.sequence,
      status: row.status,
      updatedAt: row.updatedAt,
      progress: row.progress ? JSON.parse(String(row.progress)) : undefined,
      activity: work.activity(row),
      modelOutput: work.output(row),
    }),
  )
}
