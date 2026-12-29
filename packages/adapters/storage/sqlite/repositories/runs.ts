import { DatabaseSync } from 'node:sqlite'
import { task, run, type Run } from '@faber/runtime/domain'
import type { RecordEntry, RunStore } from '@faber/runtime'
import type { Revision } from '@faber/artifacts'
import { insertRevision, readRevisions } from './revisions'
import { revisionSchema } from '../migrations/revisions'
import { initialSchema } from '../migrations/initial'
import { appendEvent, readEvents } from './events'

const query = `SELECT r.*, t.sessionId, t.input, t.createdAt, a.artifactId
  FROM runs r JOIN tasks t USING(taskId)
  LEFT JOIN revisions a ON a.runId = r.runId AND a.version = 1`

function decode(row: Record<string, unknown>): RecordEntry {
  const { taskId, sessionId, input, createdAt, runId, status, text, sequence, updatedAt } = row
  return {
    ...(row.artifactId ? { artifactId: String(row.artifactId) } : {}),
    task: task.parse({ taskId, sessionId, input, createdAt }),
    run: run.parse({ taskId, runId, status, text, sequence, updatedAt }),
  }
}

export class SqliteRunStore implements RunStore {
  private readonly db: DatabaseSync
  readonly persistent: boolean

  constructor(file = ':memory:') {
    this.persistent = file !== ':memory:'
    this.db = new DatabaseSync(file)
    this.db.exec(initialSchema)
    this.db.exec(revisionSchema)
  }

  close() {
    this.db.close()
  }

  // A state change and its cursor must either both commit or both roll back.
  private commit(next: Run, write: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      write()
      appendEvent(this.db, next)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  insert({ task, run }: RecordEntry, requestId: string, operation: 'start' | 'retry') {
    this.commit(run, () => {
      if (operation === 'start') {
        this.db.prepare('INSERT INTO tasks (taskId, sessionId, input, createdAt) VALUES (?, ?, ?, ?)')
          .run(task.taskId, task.sessionId, task.input, task.createdAt)
      }
      this.db.prepare(`INSERT INTO runs
        (runId, taskId, requestId, operation, status, text, sequence, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(run.runId, task.taskId, requestId, operation, run.status, run.text, run.sequence, run.updatedAt)
    })
  }

  update(run: Run, initial?: Revision) {
    this.commit(run, () => {
      const result = this.db.prepare(`UPDATE runs SET status = ?, text = ?, sequence = ?, updatedAt = ?
        WHERE runId = ? AND sequence = ?`)
        .run(run.status, run.text, run.sequence, run.updatedAt, run.runId, run.sequence - 1)
      if (result.changes !== 1) throw new Error('运行记录已变更')
      if (initial) {
        if (initial.runId !== run.runId || initial.version !== 1 || run.status !== 'completed') {
          throw new Error('草稿与运行不匹配')
        }
        insertRevision(this.db, initial)
      }
    })
  }

  revisions(artifactId: string) {
    return readRevisions(this.db, artifactId)
  }

  appendRevision(value: Revision) {
    const base = this.db.prepare('SELECT runId, kind, version FROM revisions WHERE artifactId = ? ORDER BY version DESC LIMIT 1')
      .get(value.artifactId)
    if (!base || base.runId !== value.runId || base.kind !== value.kind || base.version !== value.version - 1) {
      throw new Error('草稿版本不匹配')
    }
    insertRevision(this.db, value)
  }

  find(runId: string) {
    const row = this.db.prepare(query + ' WHERE r.runId = ?').get(runId)
    return row && decode(row)
  }

  byRequest(requestId: string) {
    const row = this.db.prepare(query + ' WHERE r.requestId = ?').get(requestId)
    return row && { entry: decode(row), operation: String(row.operation) }
  }

  latest(taskId: string) {
    const row = this.db.prepare(query + ' WHERE r.taskId = ? ORDER BY r.rowid DESC LIMIT 1').get(taskId)
    return row && decode(row)
  }

  history() {
    return this.db.prepare(query + ' ORDER BY r.rowid DESC LIMIT 100').all().reverse().map(decode)
  }

  unfinished() {
    return this.db.prepare(query + " WHERE r.status IN ('queued', 'running')").all().map(decode)
  }

  events(runId: string, after: number) {
    return readEvents(this.db, runId, after)
  }
}
