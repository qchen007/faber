import { WorkRepository, workSchema } from './workbench'
import type { WorkOperation } from '@faber/runtime/domain'
import { agentSchema } from '../migrations/agent-runs'
import { recordStep } from './action-calls'
import type { ActionRecord, StepRecord } from '@faber/runtime/domain'
import { DatabaseSync } from 'node:sqlite'
import { task, run, startOptions, UserError, type Run, type StartOptions, type WorkspaceChange } from '@faber/runtime/domain'
import type { RecordEntry, RunStore } from '@faber/runtime'
import type { Revision } from '@faber/artifacts'
import { insertRevision, readRevisions } from './revisions'
import { migrateDocuments, revisionSchema } from '../migrations/revisions'
import { applyChange, hasActivePrompt, readPreferences, readWorkspace, savePreferences, searchChats, schedules } from './workspace'
import { workspaceSchema } from '../migrations/workspace'
import { initialSchema } from '../migrations/initial'
import { appendEvent, readEvents } from './events'

const query = `SELECT r.*, g.snapshot AS agent,
  (SELECT callId FROM action_calls ac WHERE ac.runId=r.runId AND ac.state='unknown' AND ac.operation='write' LIMIT 1) AS unresolved, t.sessionId, t.input, t.createdAt, a.artifactId, m.selection, x.snapshot, x.options
  FROM runs r JOIN tasks t USING(taskId)
  LEFT JOIN agent_runs g ON g.runId = r.runId
  LEFT JOIN run_contexts x ON x.runId = r.runId
  LEFT JOIN run_models m ON m.runId = r.runId
  LEFT JOIN revisions a ON a.runId = r.runId AND a.version = 1`

function decode(row: Record<string, unknown>): RecordEntry {
  const { taskId, sessionId, input, createdAt, runId, status, text, sequence, updatedAt } = row
  return {
    ...(row.artifactId ? { artifactId: String(row.artifactId) } : {}),
    task: task.parse({ taskId, sessionId, input, createdAt }),
    run: run.parse({ taskId, runId, status, text, sequence, updatedAt,
      ...(row.agent ? { agent: { ...JSON.parse(String(row.agent)), ...(!!row.unresolved && {callId:row.unresolved,outcome:'unknown'}) } } : {}),
      ...(row.snapshot ? { context: JSON.parse(String(row.snapshot)) } : {}),
      ...(row.selection ? { model: JSON.parse(String(row.selection)) } : {}) }),
  }
}

export class SqliteRunStore implements RunStore {
  private readonly db: DatabaseSync
  readonly persistent: boolean
  readonly work: WorkRepository

  constructor(file = ':memory:', projectFile?: string) {
    this.persistent = file !== ':memory:'
    this.db = new DatabaseSync(file)
    const attached = !this.persistent && !!projectFile
    if (attached) this.db.prepare('ATTACH DATABASE ? AS catalog').run(projectFile)
    this.work = new WorkRepository(this.db, !this.persistent, attached)
    this.db.exec(initialSchema)
    this.db.exec(revisionSchema)
    this.transaction(() => {
      migrateDocuments(this.db)
      this.db.exec(workSchema + workspaceSchema(attached ? 'catalog' : 'main') + agentSchema)
      if (!this.db.prepare('PRAGMA table_info(chat_settings)').all().some(column => column.name === 'contextStartRunId'))
        this.db.exec('ALTER TABLE chat_settings ADD COLUMN contextStartRunId TEXT')
      // The prior worker may have terminated between cancellation and a late external receipt.
      this.db.exec(`UPDATE action_calls SET state='unknown' WHERE state='dispatchCommitted'
        AND runId IN (SELECT runId FROM runs WHERE status NOT IN ('queued','running'))`)
    })
  }

  close() {
    this.db.close()
  }

  // A state change and its cursor must either both commit or both roll back.
  private transaction<T>(write: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = write()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private commit(next: Run, write: () => void) {
    this.transaction(() => {
      write()
      appendEvent(this.db, next)
    })
  }

  workspace(change?: WorkspaceChange) {
    if (!change) return readWorkspace(this.db)
    return this.transaction(() => {
      if (change.type === 'removeProject') {
        const binding = this.work.binding(change.id)
        if (binding) this.work.unbind(binding.bindingId, binding.generation)
      }
      applyChange(this.db, change)
      return readWorkspace(this.db)
    })
  }

  schedules() { return schedules(this.db) }

  search(text: string) { return searchChats(this.db, text) }

  conversation(sessionId: string) {
    return this.db.prepare(query + ' WHERE t.sessionId=? ORDER BY r.rowid').all(sessionId).map(decode)
  }

  chatState(sessionId: string) {
    const row = this.db.prepare(`SELECT projectId, preferences, contextStartTaskId, contextStartRunId FROM chats c
      LEFT JOIN chat_settings s ON s.sessionId=c.id WHERE c.id=?`).get(sessionId)
    return row && { ...readPreferences(row), projectId: row.projectId === null ? null : String(row.projectId) }
  }

  hasActivePrompt(sessionId: string) { return hasActivePrompt(this.db, sessionId) }

  // Newest tasks first. A later retry updates its original turn, never its position.
  *contextTurns(sessionId: string, afterTaskId?: string, afterRunId?: string) {
    const boundary = afterTaskId && this.db.prepare('SELECT rowid FROM tasks WHERE taskId=? AND sessionId=?')
      .get(afterTaskId, sessionId)
    if (afterTaskId && !boundary) throw new UserError('上下文起点已失效，请重置上下文。')
    const reset = afterRunId && this.db.prepare('SELECT r.rowid FROM runs r JOIN tasks USING(taskId) WHERE r.runId=? AND sessionId=?')
      .get(afterRunId, sessionId)
    if (afterRunId && !reset) throw new UserError('上下文起点已失效，请重置上下文。')
    // A checkpoint follow-up has its own user message. Local review/write runs never enter model history.
    const rows = this.db.prepare(`SELECT t.input, r.runId, r.text, w.bindingId, json_extract(a.snapshot,'$.spec.feedback') feedback
      FROM tasks t JOIN chats c ON c.id=t.sessionId JOIN runs r USING(taskId)
      JOIN run_models m USING(runId) LEFT JOIN agent_runs a USING(runId) LEFT JOIN work_runs w USING(runId)
      LEFT JOIN project_directories b ON b.bindingId=w.bindingId AND b.projectId=c.projectId
      WHERE t.sessionId=? AND (t.rowid>? OR (w.purpose='continue' AND r.rowid>?))
        AND substr(t.input,1,1)<>'/' AND r.status='completed' AND length(r.text)>0
        AND (((a.runId IS NULL OR (json_extract(a.snapshot,'$.spec.deliverable')='answer'
          AND NOT EXISTS (SELECT 1 FROM action_calls ac WHERE ac.runId=r.runId AND ac.operation IN ('write','check'))))
          AND r.rowid=(
          SELECT x.rowid FROM runs x JOIN run_models m ON m.runId=x.runId
          WHERE x.taskId=t.taskId AND x.status='completed' AND length(x.text)>0 ORDER BY x.rowid DESC LIMIT 1
        )) OR (b.bindingId IS NOT NULL AND w.purpose IN ('work','continue')))
      ORDER BY CASE WHEN w.runId IS NULL THEN (SELECT min(y.rowid) FROM runs y WHERE y.taskId=t.taskId)
        ELSE r.rowid END DESC`).iterate(sessionId, boundary ? Number(boundary.rowid) : 0, reset ? Number(reset.rowid) : null)
    for (const row of rows) {
      const user = String(row.feedback || row.input)
      if (!user.startsWith('/')) yield { runId: String(row.runId), user, assistant: String(row.text),
        ...(row.bindingId && { coding: true }) }
    }
  }

  insert({ task, run }: RecordEntry, requestId: string, operation: 'start' | 'retry', slot?: string, options?: StartOptions, command?: WorkOperation) {
    this.commit(run, () => {
      if (slot) {
        const claimed = this.db.prepare(`UPDATE schedules SET lastSlot=? WHERE id=? AND enabled=1
          AND (lastSlot IS NULL OR lastSlot < ?)`).run(slot, task.sessionId, slot)
        if (!claimed.changes) throw new Error('本次定时已处理')
      }
      if ((options?.initialPreferences || options?.initialProjectId) && this.chatState(task.sessionId))
        throw new UserError('会话已存在，请刷新后再发送。')
      if (options?.initialProjectId && !this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(options.initialProjectId))
        throw new UserError('项目已移除，请重新选择。')
      const spec = run.agent?.spec
      const project = spec?.mode === 'coding' ? this.work.project(spec.bindingId) : options?.initialProjectId
      this.db.prepare(`INSERT INTO chats(id, title, updatedAt, projectId) VALUES (?, substr(?,1,50), ?, ?)
        ON CONFLICT(id) DO UPDATE SET title=coalesce(chats.title, excluded.title), updatedAt=excluded.updatedAt`)
        .run(task.sessionId, task.input, run.updatedAt, project ?? null)
      if (options?.initialPreferences) savePreferences(this.db, task.sessionId, options.initialPreferences)
      if (operation === 'start') {
        this.db.prepare('INSERT INTO tasks (taskId, sessionId, input, createdAt) VALUES (?, ?, ?, ?)')
          .run(task.taskId, task.sessionId, task.input, task.createdAt)
      }
      this.db.prepare(`INSERT INTO runs
        (runId, taskId, requestId, operation, status, text, sequence, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(run.runId, task.taskId, requestId, operation, run.status, run.text, run.sequence, run.updatedAt)
      recordStep(this.db, run)
      this.work.insert(run, command)
      if (run.model) this.db.prepare('INSERT INTO run_models VALUES (?, ?)').run(run.runId, JSON.stringify(run.model))
      if (run.context || options) this.db.prepare('INSERT INTO run_contexts(runId, snapshot, options) VALUES (?, ?, ?)')
        .run(run.runId, run.context ? JSON.stringify(run.context) : null, options ? JSON.stringify(options) : null)
    })
  }

  control(id: string) {
    return this.db.prepare('SELECT runId, operation, expected FROM control_requests WHERE requestId=?').get(id) as
      { runId: string; operation: string; expected: number } | undefined
  }

  action(runId: string, callId: string) {
    return this.db.prepare('SELECT *, stepKey AS key FROM action_calls WHERE runId=? AND callId=?')
      .get(runId, callId) as unknown as ActionRecord | undefined
  }

  update(run: Run, initial?: Revision, record?: StepRecord) {
    this.commit(run, () => {
      const result = this.db.prepare(`UPDATE runs SET status = ?, text = ?, sequence = ?, updatedAt = ?
        WHERE runId = ? AND sequence = ?`)
        .run(run.status, run.text, run.sequence, run.updatedAt, run.runId, run.sequence - 1)
      if (result.changes !== 1) throw new Error('运行记录已变更')
      // Keep private work records and intermediate replies out of the plaintext journal.
      const { coding, modelOutput, ...journal } = record ?? {}
      if (coding) this.work.save(run, coding)
      if (modelOutput) this.work.saveOutput(run, modelOutput)
      recordStep(this.db, run, journal)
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
    return row && { entry: decode(row), operation: String(row.operation),
      ...(row.options ? { options: startOptions.parse(JSON.parse(String(row.options))) } : {}) }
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
    return readEvents(this.db, runId, after, this.work)
  }
}
