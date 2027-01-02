import type { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  UserError,
  modelOutput,
  projectActivity,
  workStep,
  type CodingOptions,
  type WorkStore,
  type WorkspaceRoot,
  type WorkDetail,
  type WorkStep,
  type StepRecord,
  type StepResult,
  type Run,
  type WorkOperation,
  type Repository,
} from '@faber/runtime/domain'

export const workSchema = `
 CREATE TABLE IF NOT EXISTS agent_outputs(
   runId TEXT NOT NULL REFERENCES runs ON DELETE CASCADE,sequence INTEGER NOT NULL,
   body BLOB NOT NULL, PRIMARY KEY(runId,sequence)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS work_runs(
   runId TEXT PRIMARY KEY REFERENCES runs ON DELETE CASCADE,
   projectId TEXT NOT NULL,bindingId TEXT NOT NULL, changeId TEXT, purpose TEXT NOT NULL, command TEXT
 ) STRICT;
 CREATE TABLE IF NOT EXISTS work_steps(
   runId TEXT NOT NULL REFERENCES work_runs ON DELETE CASCADE,sequence INTEGER NOT NULL,
   changeId TEXT UNIQUE,body BLOB NOT NULL, PRIMARY KEY(runId,sequence)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS review_decisions(
   requestId TEXT PRIMARY KEY,changeId TEXT NOT NULL REFERENCES work_steps(changeId) ON DELETE CASCADE,
   command TEXT NOT NULL, decision TEXT NOT NULL
 ) STRICT;
`
const stale = () => new UserError('项目目录绑定已变更，请刷新后在当前项目中重新发送。')

export class WorkRepository implements WorkStore {
  private key?: Buffer
  constructor(
    private db: DatabaseSync,
    temporary: boolean,
    private attached: boolean,
  ) {
    if (temporary) this.key = randomBytes(32)
  }
  unlock(key: Uint8Array) {
    if (!this.key && key.byteLength === 32) this.key = Buffer.from(key)
  }
  private ensureIdle() {
    if (this.active()) throw new UserError('请先停止项目任务。')
  }
  active() {
    return !!this.db
      .prepare("SELECT 1 FROM work_runs JOIN runs USING(runId) WHERE status IN ('queued','running')")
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
        this.db.prepare('INSERT INTO projects VALUES(?,?)').run(projectId, name)
      }
      const old = this.binding(projectId)
      const same = old?.identity === root.identity
      if (old && !same) this.ensureResolved(old.bindingId)
      const bindingId = same ? old.bindingId : crypto.randomUUID()
      const generation = same ? old.generation : (old?.generation ?? 0) + 1
      this.db.prepare(`INSERT INTO project_directories(projectId,bindingId,generation,identity,root,name,branch)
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
    const pending = (schema: 'main' | 'catalog') => this.db.prepare(`
      SELECT 1 FROM ${schema}.action_calls a JOIN ${schema}.work_runs w USING(runId)
      WHERE bindingId=? AND a.operation='write' AND a.state IN ('dispatchCommitted','unknown')`).get(bindingId)
    if (pending('main') || (this.attached &&
        this.db.prepare("SELECT 1 FROM catalog.sqlite_schema WHERE name='work_runs'").get() && pending('catalog')))
      throw new UserError('请先核对未确认的写入。')
  }
  unbind(bindingId: string, generation: number) {
    this.ensureIdle()
    this.ensureResolved(bindingId)
    if (!this.db.prepare('DELETE FROM project_directories WHERE bindingId=? AND generation=?')
        .run(bindingId, generation).changes) throw stale()
  }
  project(bindingId: string) {
    const row = this.db.prepare('SELECT projectId FROM project_directories WHERE bindingId=?').get(bindingId)
    if (!row) throw stale()
    return String(row.projectId)
  }
  root(spec: Pick<CodingOptions, 'bindingId' | 'generation'>) {
    if (!this.key) throw new UserError('系统安全存储不可用，无法保存项目记录。请使用临时模式。')
    const row = this.db.prepare(`SELECT d.root, d.identity, d.branch, p.name FROM project_directories d
      JOIN projects p ON p.id=d.projectId WHERE d.bindingId=? AND d.generation=?`).get(spec.bindingId, spec.generation)
    if (!row) throw stale()
    return { path: String(row.root), identity: String(row.identity), name: String(row.name), branch: String(row.branch) }
  }
  budget(taskId: string) {
    const row = this.db
      .prepare(`SELECT max(json_extract(a.snapshot,'$.tokens')) AS tokens,
      max(json_extract(a.snapshot,'$.turn')) AS turns,max(json_extract(a.snapshot,'$.tools')) AS tools
      FROM runs r JOIN agent_runs a USING(runId) WHERE r.taskId=?`)
      .get(taskId)!
    return { tokens: Number(row.tokens), turns: Number(row.turns), tools: Number(row.tools) }
  }
  tasks(projectId: string) {
    return this.db
      .prepare(`SELECT taskId FROM work_runs w JOIN runs r USING(runId)
      WHERE projectId=? GROUP BY taskId ORDER BY max(r.updatedAt) DESC, taskId`)
      .all(projectId)
      .map((r) => String(r.taskId))
  }
  runs(taskId: string) {
    return this.db
      .prepare('SELECT runId FROM runs JOIN work_runs USING(runId) WHERE taskId=? ORDER BY runs.rowid')
      .all(taskId)
      .map((r) => String(r.runId))
  }
  insert(run: Run, command?: WorkOperation) {
    const spec = run.agent?.spec
    if (spec?.mode !== 'coding') return
    this.root(spec)
    this.db
      .prepare('INSERT INTO work_runs VALUES(?,?,?,?,?,?)')
      .run(
        run.runId,
        this.project(spec.bindingId),
        spec.bindingId,
        spec.changeId,
        spec.purpose,
        command ? JSON.stringify(command) : null,
      )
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
    this.db
      .prepare('INSERT INTO work_steps VALUES(?,?,?,?)')
      .run(run.runId, run.sequence, step.kind === 'change' ? step.change.changeId : null, data)
  }
  private decode(row: Record<string, unknown>) {
    return workStep.parse(this.open(row.runId + ':' + row.sequence, row.body))
  }
  stepResult(runId: string, sequence: number): StepResult {
    const row = this.db.prepare('SELECT * FROM work_steps WHERE runId=? AND sequence=?').get(runId, sequence)
    const step = row && this.decode(row)
    if (step?.kind === 'source') return { kind: 'read', start: step.source.start, text: step.source.text }
    if (step?.kind === 'list') {
      const { count, offset, more, matches } = step
      return { kind: 'list', count, offset, more, paths: matches.map(m => m.path) }
    }
    throw new UserError('这条记录没有保存文件或目录内容。')
  }
  // Enrich explicit reads only. Never copy private work records to the plaintext event journal.
  activity(row: Record<string, unknown>) {
    if (this.key && row.body) return projectActivity(this.decode(row))
  }
  change(taskId: string, changeId: string) {
    const row = this.db
      .prepare('SELECT s.* FROM work_steps s JOIN runs USING(runId) WHERE taskId=? AND s.changeId=?')
      .get(taskId, changeId)
    const item = row && this.decode(row)
    if (item?.kind !== 'change') throw new UserError('变更版本不存在。')
    return item.change
  }
  detail(taskId: string) {
    const data: WorkDetail = {
      versions: [],
      evidence: [],
      checks: [],
      comparison: [],
      decision: 'pending',
      reviewId: null,
      receipts: [],
      checkpoint: null,
    }
    for (const row of this.db
      .prepare(
        'SELECT s.* FROM work_steps s JOIN runs r USING(runId) WHERE taskId=? ORDER BY r.rowid,s.sequence',
      )
      .iterate(taskId)) {
      const step = this.decode(row)
      switch (step.kind) {
        case 'change': {
          const { changeId, files, digest, reverse } = step.change
          data.versions.push({ changeId, paths: files.map((f) => f.path), digest, reverse })
          data.comparison = []
          break
        }
        case 'source':
          data.evidence.push(step.source)
          break
        case 'check':
          data.checks.push(step.check)
          break
        case 'comparison':
          data.comparison = step.items
          break
        case 'checkpoint':
          data.checkpoint = step
          break
      }
    }
    const id = data.versions.at(-1)?.changeId
    if (id) {
      const decision = this.db
        .prepare(
          'SELECT requestId,decision,command FROM review_decisions WHERE changeId=? ORDER BY rowid DESC LIMIT 1',
        )
        .get(id)
      if (decision) {
        data.reviewId = String(decision.requestId)
        const source = JSON.parse(String(decision.command)).fromRunId
        const changed = this.db
          .prepare(
            "SELECT 1 FROM runs JOIN work_runs USING(runId) WHERE taskId=? AND purpose='continue' AND runs.rowid>(SELECT rowid FROM runs WHERE runId=?)",
          )
          .get(taskId, source)
        if (!changed) data.decision = decision.decision as WorkDetail['decision']
      }
    }
    data.receipts = this.db
      .prepare(`SELECT a.runId,stepKey,state,callId,w.changeId FROM action_calls a
      JOIN work_runs w USING(runId) JOIN runs r USING(runId)
      WHERE r.taskId=? AND a.operation='write' ORDER BY a.rowid`)
      .all(taskId)
      .map((r) => ({
        runId: String(r.runId),
        index: Number(String(r.stepKey).slice(5)),
        state: String(r.state),
        callId: String(r.callId),
        changeId: String(r.changeId),
      }))
    return data
  }
  previous(command: WorkOperation) {
    const row = this.db
      .prepare('SELECT runId,command FROM runs LEFT JOIN work_runs USING(runId) WHERE requestId=?')
      .get(command.requestId)
    const decision = this.db
      .prepare('SELECT command FROM review_decisions WHERE requestId=?')
      .get(command.requestId)
    if (!row && !decision) return
    if ((row ?? decision)?.command !== JSON.stringify(command)) throw new UserError('请求标识冲突。')
    return String(row?.runId ?? command.fromRunId)
  }
  review(command: Extract<WorkOperation, { type: 'reviewChange' }>) {
    this.db
      .prepare('INSERT INTO review_decisions VALUES(?,?,?,?)')
      .run(command.requestId, command.changeId, JSON.stringify(command), command.decision)
  }
}
