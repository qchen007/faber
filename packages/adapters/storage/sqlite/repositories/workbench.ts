import type { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  UserError,
  workStep,
  type CodingOptions,
  type WorkStore,
  type RootGrant,
  type WorkDetail,
  type WorkStep,
  type Run,
  type WorkOperation,
  type Repository,
} from '@faber/runtime/domain'

export const workSchema = `
 CREATE TABLE IF NOT EXISTS workspace_bindings(
   projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
   bindingId TEXT PRIMARY KEY, generation INTEGER NOT NULL, identity TEXT NOT NULL,
   name TEXT NOT NULL, branch TEXT NOT NULL, active INTEGER NOT NULL, UNIQUE(projectId,generation)
 ) STRICT;
 CREATE UNIQUE INDEX IF NOT EXISTS active_binding ON workspace_bindings(projectId) WHERE active=1;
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
const stale = () => new UserError('目录绑定已失效，请重新选择原文件夹。')

export class WorkRepository implements WorkStore {
  private live = new Map<string, RootGrant>()
  private offers = new Map<string, { projectId: string; root: RootGrant; expires: number }>()
  private key?: Buffer
  constructor(
    private db: DatabaseSync,
    temporary: boolean,
  ) {
    if (temporary) this.key = randomBytes(32)
  }
  unlock(key: Uint8Array) {
    if (!this.key && key.byteLength === 32) this.key = Buffer.from(key)
  }
  offer(projectId: string, ticket: string, root: RootGrant) {
    this.offers.clear()
    this.offers.set(ticket, { projectId, root, expires: Date.now() + 60000 })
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
    const row = this.db
      .prepare('SELECT * FROM workspace_bindings WHERE projectId=? AND active=1')
      .get(projectId)
    if (!row) return
    const bindingId = String(row.bindingId)
    const root = this.live.get(bindingId)
    return {
      projectId,
      bindingId,
      generation: Number(row.generation),
      name: String(row.name),
      branch: String(row.branch),
      authorized: !!root,
      ...(root && { root: root.path }),
    }
  }
  bind(projectId: string, ticket: string) {
    this.ensureIdle()
    const offer = this.offers.get(ticket)
    this.offers.delete(ticket)
    if (!offer || offer.projectId !== projectId || offer.expires <= Date.now()) throw stale()
    const { root } = offer
    if (!this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) {
      const label = root.name.slice(0, 88).trim() || '工作区'
      let name = label
      for (let i = 2; this.db.prepare('SELECT 1 FROM projects WHERE name=? COLLATE NOCASE').get(name); i++)
        name = label + ' ' + i
      this.db.prepare('INSERT INTO projects VALUES(?,?)').run(projectId, name)
    }
    const old = this.db
      .prepare('SELECT * FROM workspace_bindings WHERE projectId=? ORDER BY generation DESC LIMIT 1')
      .get(projectId)
    if (old?.active && old.identity === root.identity) {
      this.db
        .prepare('UPDATE workspace_bindings SET branch=? WHERE bindingId=?')
        .run(root.branch, old.bindingId!)
      this.live.set(String(old.bindingId), root)
    } else {
      if (old?.active) this.unbind(String(old.bindingId), Number(old.generation))
      const bindingId = crypto.randomUUID()
      this.db
        .prepare('INSERT INTO workspace_bindings VALUES(?,?,?,?,?,?,1)')
        .run(projectId, bindingId, Number(old?.generation ?? 0) + 1, root.identity, root.name, root.branch)
      this.live.set(bindingId, root)
    }
    return this.binding(projectId)!
  }
  unbind(bindingId: string, generation: number) {
    this.ensureIdle()
    if (
      this.db
        .prepare(`SELECT 1 FROM action_calls a JOIN work_runs w USING(runId)
      WHERE bindingId=? AND a.operation='write' AND a.state IN ('dispatchCommitted','unknown')`)
        .get(bindingId)
    )
      throw new UserError('请先核对未确认的写入。')
    if (
      !this.db
        .prepare('UPDATE workspace_bindings SET active=0 WHERE bindingId=? AND generation=? AND active=1')
        .run(bindingId, generation).changes
    )
      throw stale()
    this.live.delete(bindingId)
  }
  project(bindingId: string) {
    const row = this.db
      .prepare('SELECT projectId FROM workspace_bindings WHERE bindingId=? AND active=1')
      .get(bindingId)
    if (!row) throw stale()
    return String(row.projectId)
  }
  root(spec: Pick<CodingOptions, 'bindingId' | 'generation'>) {
    if (!this.key) throw new UserError('系统安全存储不可用，无法保存项目记录。请使用临时模式。')
    const value = this.live.get(spec.bindingId)
    if (!value || this.binding(this.project(spec.bindingId))?.generation !== spec.generation) throw stale()
    return value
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
  save(run: Run, step: WorkStep) {
    if (!this.key) throw stale()
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce)
    cipher.setAAD(Buffer.from(run.runId + ':' + run.sequence))
    const payload = cipher.update(JSON.stringify(workStep.parse(step)))
    const data = Buffer.concat([nonce, payload, cipher.final(), cipher.getAuthTag()])
    this.db
      .prepare('INSERT INTO work_steps VALUES(?,?,?,?)')
      .run(run.runId, run.sequence, step.kind === 'change' ? step.change.changeId : null, data)
  }
  private decode(row: Record<string, unknown>) {
    try {
      const data = Buffer.from(row.body as Uint8Array)
      const cipher = createDecipheriv('aes-256-gcm', this.key!, data.subarray(0, 12))
      cipher.setAuthTag(data.subarray(-16))
      cipher.setAAD(Buffer.from(row.runId + ':' + row.sequence))
      return workStep.parse(
        JSON.parse(Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString()),
      )
    } catch {
      throw new UserError('工作记录已损坏或系统密钥不可用。')
    }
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
