import type { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  UserError,
  modelOutput,
  projectActivity,
  workStep,
  type BindingRef,
  type WorkStore,
  type WorkspaceRoot,
  type WorkStep,
  type StepRecord,
  type StepResult,
  type Run,
  type Repository,
} from '@faber/runtime/domain'

export const workSchema = `
 CREATE TABLE IF NOT EXISTS agent_outputs(
   runId TEXT NOT NULL REFERENCES runs ON DELETE CASCADE,sequence INTEGER NOT NULL,
   body BLOB NOT NULL, PRIMARY KEY(runId,sequence)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS project_runs(
   runId TEXT PRIMARY KEY REFERENCES runs ON DELETE CASCADE,
   projectId TEXT NOT NULL,bindingId TEXT NOT NULL
 ) STRICT;
 CREATE TABLE IF NOT EXISTS execution_steps(
   runId TEXT NOT NULL REFERENCES runs ON DELETE CASCADE,sequence INTEGER NOT NULL,
   body BLOB NOT NULL, PRIMARY KEY(runId,sequence)
 ) STRICT;
`
const stale = () => new UserError('项目目录绑定已变更，请刷新后在当前项目中重新发送。')

export class WorkRepository implements WorkStore {
  private key?: Buffer
  private failed = false
  constructor(private db: DatabaseSync) {}
  keyFailed() {
    this.failed = true
  }
  unlock(key: Uint8Array) {
    if (!this.key && key.byteLength === 32) this.key = Buffer.from(key)
  }
  private ensureIdle() {
    if (this.active()) throw new UserError('请先停止项目任务。')
  }
  active() {
    return !!this.db
      .prepare("SELECT 1 FROM project_runs JOIN runs USING(runId) WHERE status IN ('queued','running')")
      .get()
  }
  binding(projectId: string): Repository | undefined {
    const row = this.db.prepare('SELECT * FROM project_directories WHERE projectId=?').get(projectId)
    if (!row) return
    return {
      projectId,
      bindingId: String(row.bindingId),
      generation: Number(row.generation),
      identity: String(row.identity),
      root: String(row.root),
      name: String(row.name),
      branch: String(row.branch),
    }
  }
  bind(projectId: string, root: WorkspaceRoot) {
    this.ensureIdle()
    this.db.exec('SAVEPOINT bind_directory')
    try {
      if (!this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) {
        const label = root.name.slice(0, 88).trim() || '工作区'
        let name = label
        for (let i = 2; this.db.prepare('SELECT 1 FROM projects WHERE name=? COLLATE NOCASE').get(name); i++)
          name = label + ' ' + i
        this.db.prepare('INSERT INTO projects(id,name) VALUES(?,?)').run(projectId, name)
      }
      const old = this.binding(projectId)
      const same = old?.identity === root.identity
      if (old && !same) this.ensureResolved(old.bindingId)
      const bindingId = same ? old.bindingId : crypto.randomUUID()
      const generation = same ? old.generation : (old?.generation ?? 0) + 1
      this.db
        .prepare(`INSERT INTO project_directories(projectId,bindingId,generation,identity,root,name,branch)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(projectId) DO UPDATE SET
        bindingId=excluded.bindingId,generation=excluded.generation,identity=excluded.identity,
        root=excluded.root,name=excluded.name,branch=excluded.branch`)
        .run(projectId, bindingId, generation, root.identity, root.path, root.name, root.branch)
      const binding = this.binding(projectId)!
      this.db.exec('RELEASE bind_directory')
      return binding
    } catch (error) {
      this.db.exec('ROLLBACK TO bind_directory; RELEASE bind_directory')
      throw error
    }
  }
  private ensureResolved(bindingId: string) {
    if (
      this.db
        .prepare(`SELECT 1 FROM action_calls a JOIN project_runs w USING(runId)
      WHERE bindingId=? AND a.operation='write' AND a.state IN ('dispatchCommitted','unknown')`)
        .get(bindingId)
    )
      throw new UserError('请先核对未确认的写入。')
  }
  unbind(bindingId: string, generation: number) {
    this.ensureIdle()
    this.ensureResolved(bindingId)
    if (
      !this.db
        .prepare('DELETE FROM project_directories WHERE bindingId=? AND generation=?')
        .run(bindingId, generation).changes
    )
      throw stale()
  }
  project(bindingId: string) {
    const row = this.db.prepare('SELECT projectId FROM project_directories WHERE bindingId=?').get(bindingId)
    if (!row) throw stale()
    return String(row.projectId)
  }
  requireKey() {
    if (!this.key)
      throw new UserError(
        this.failed ? '系统安全存储不可用，无法保存项目记录。' : '项目记录密钥加载中，请稍后重试。',
      )
  }
  root(spec: BindingRef) {
    this.requireKey()
    const row = this.db
      .prepare(`SELECT d.root, d.identity, d.branch, p.name FROM project_directories d
      JOIN projects p ON p.id=d.projectId WHERE d.bindingId=? AND d.generation=?`)
      .get(spec.bindingId, spec.generation)
    if (!row) throw stale()
    return {
      path: String(row.root),
      identity: String(row.identity),
      name: String(row.name),
      branch: String(row.branch),
    }
  }
  tasks(projectId: string) {
    return this.db
      .prepare(`SELECT taskId FROM project_runs w JOIN runs r USING(runId)
      WHERE projectId=? GROUP BY taskId ORDER BY max(r.updatedAt) DESC, taskId`)
      .all(projectId)
      .map((r) => String(r.taskId))
  }
  insert(run: Run) {
    const ref = run.agent?.spec.binding
    if (!ref) return
    this.db
      .prepare('INSERT INTO project_runs(runId, projectId, bindingId) VALUES(?,?,?)')
      .run(run.runId, this.project(ref.bindingId), ref.bindingId)
  }
  private seal(id: string, value: unknown) {
    if (!this.key) throw stale()
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce)
    cipher.setAAD(Buffer.from(id))
    const payload = cipher.update(JSON.stringify(value))
    return Buffer.concat([nonce, payload, cipher.final(), cipher.getAuthTag()])
  }
  private open(id: string, body: unknown): unknown {
    try {
      const data = Buffer.from(body as Uint8Array)
      const cipher = createDecipheriv('aes-256-gcm', this.key!, data.subarray(0, 12))
      cipher.setAuthTag(data.subarray(-16))
      cipher.setAAD(Buffer.from(id))
      return JSON.parse(Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString())
    } catch {
      throw new UserError('工作记录已损坏或系统密钥不可用。')
    }
  }
  saveOutput(run: Run, value: NonNullable<StepRecord['modelOutput']>) {
    // Attachment runs can operate without a system key. Never fall back to plaintext history.
    if (!this.key) return
    const data = this.seal('output:' + run.runId + ':' + run.sequence, modelOutput.parse(value))
    this.db.prepare('INSERT INTO agent_outputs VALUES(?,?,?)').run(run.runId, run.sequence, data)
  }
  output(row: Record<string, unknown>) {
    if (this.key && row.output)
      return modelOutput.parse(this.open('output:' + row.runId + ':' + row.sequence, row.output))
  }
  save(run: Run, step: WorkStep) {
    const data = this.seal(run.runId + ':' + run.sequence, workStep.parse(step))
    this.db.prepare('INSERT INTO execution_steps VALUES(?,?,?)').run(run.runId, run.sequence, data)
  }
  private decode(row: Record<string, unknown>) {
    return workStep.parse(this.open(row.runId + ':' + row.sequence, row.body))
  }
  stepResult(runId: string, sequence: number): StepResult {
    const row = this.db
      .prepare('SELECT * FROM execution_steps WHERE runId=? AND sequence=?')
      .get(runId, sequence)
    const step = row && this.decode(row)
    if (step?.kind === 'source') return { kind: 'read', start: step.source.start, text: step.source.text }
    if (step?.kind === 'list') {
      const { count, offset, more, matches } = step
      return { kind: 'list', count, offset, more, paths: matches.map((m) => m.path) }
    }
    if (step?.kind === 'check') return { kind: 'check', report: step.check }
    if (step?.kind === 'change') return { kind: 'change', files: step.change.files }
    throw new UserError('这条记录没有保存文件或目录内容。')
  }
  // Enrich explicit reads only. Never copy private work records to the plaintext event journal.
  activity(row: Record<string, unknown>) {
    if (this.key && row.body) return projectActivity(this.decode(row))
  }
}
