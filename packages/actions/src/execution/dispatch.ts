import { ActionError } from './invoke'
import { RunPolicy, type Authority, type Scope, type SessionPermission } from '../policy/evaluate'
import { bindOperation, validDecision, type Challenge, type Consent } from '../approvals/request'

export class UnknownEffect extends ActionError {}
export interface OperationRequest<T> {
  key: string
  scope: Scope
  payload: string
  title: string
  detail: string
  authority(): Authority
  perform(permit: Permit): Promise<T>
  evidence?(result: T): string
}
export interface Permit {
  dispatchId: string
  callId: string
  digest: string
  expiresAt: number
}
interface Log {
  callId: string
  key: string
  operation: string
  digest: string
  target: string
  state:
    | 'proposed'
    | 'awaitingApproval'
    | 'authorized'
    | 'dispatchCommitted'
    | 'succeeded'
    | 'failed'
    | 'notExecuted'
    | 'unknown'
    | 'rejected'
    | 'voided'
  approvalId?: string
  expiresAt?: number
  dispatchId?: string
  evidence?: string
}
export interface DispatchContext {
  permission?: SessionPermission
  signal: AbortSignal
  deadlineAt: number
  ready(): Promise<void>
  controlVersion?(): number
  log(action: Log, detail: string): void
  decide(c: Challenge, signal: AbortSignal): Promise<Consent>
}

export class ActionGate {
  readonly policy: RunPolicy
  private keys = new Set<string>()
  private lastEpoch = 0
  constructor(private ctx: DispatchContext) {
    this.policy = new RunPolicy(ctx.permission)
  }

  async invoke<T>(request: OperationRequest<T>): Promise<T> {
    const { key, payload, title, detail } = request
    const scope = Object.freeze({ ...request.scope })
    if (this.keys.has(key)) throw new ActionError('该步骤已经处理。')
    this.keys.add(key)
    const { signal, deadlineAt } = this.ctx
    await this.ctx.ready()
    signal.throwIfAborted()
    const callId = crypto.randomUUID()
    const digest = bindOperation(scope, callId, payload)
    const action: Log = {
      callId,
      digest,
      key,
      target: scope.target,
      operation: scope.effect,
      state: 'proposed',
    }
    const record = (state: Log['state'], label: string) => this.ctx.log({ ...action, state }, label)
    record('proposed', title)
    const epoch = this.ctx.controlVersion?.() ?? 0
    if (epoch !== this.lastEpoch) {
      this.policy.clearGrants()
      this.lastEpoch = epoch
    }
    const verdict = this.policy.evaluate(scope, request.authority())
    const reject = (reason: string): never => {
      record('rejected', reason)
      throw new ActionError(reason)
    }
    if (verdict === 'deny') return reject('操作不在允许范围内。')
    let expiresAt = deadlineAt
    while (verdict === 'ask') {
      const version = this.ctx.controlVersion?.()
      const approvalId = crypto.randomUUID()
      expiresAt = Math.min(deadlineAt, Date.now() + 120_000)
      Object.assign(action, { approvalId, expiresAt })
      const c: Challenge = {
        approvalId,
        nonce: crypto.randomUUID(),
        digest,
        expiresAt,
        title,
        detail,
        remember: scope.capability === 'share-fragment' || scope.effect === 'read',
      }
      record('awaitingApproval', '等待审批 · ' + title)
      const timeout = AbortSignal.timeout(Math.max(0, expiresAt - Date.now()))
      const wait = AbortSignal.any([signal, timeout])
      const answer = await this.ctx.decide(Object.freeze(c), wait).catch(() => undefined)
      signal.throwIfAborted()
      if (!answer || timeout.aborted || !validDecision(c, answer)) {
        this.policy.revoke(scope)
        return reject('审批被拒绝或已过期。')
      }
      await this.ctx.ready()
      if (version !== this.ctx.controlVersion?.()) continue
      if (answer.choice === 'scope') this.policy.grant(scope)
      break
    }
    if (verdict !== 'ask') await this.ctx.ready()
    signal.throwIfAborted()
    const recheck = () =>
      Date.now() < expiresAt &&
      !signal.aborted &&
      bindOperation(request.scope, callId, request.payload) === digest &&
      (verdict === 'ask'
        ? this.policy.evaluate(scope, request.authority()) !== 'deny'
        : this.policy.evaluate(scope, request.authority()) === 'allow')
    if (!recheck()) return reject('操作或授权范围已变化。')
    record('authorized', '已核准 · ' + title)
    const dispatchId = crypto.randomUUID()
    action.dispatchId = dispatchId
    record('dispatchCommitted', '执行 · ' + title)
    let result: T
    try {
      if (!recheck()) throw new ActionError('派发前操作已失效。')
      result = await request.perform({ callId, dispatchId, digest, expiresAt })
    } catch (error) {
      const unknown = error instanceof UnknownEffect
      record(
        unknown ? 'unknown' : signal.aborted ? 'notExecuted' : 'failed',
        unknown ? '结果未知，需核对' : '调用未完成 · ' + title,
      )
      throw error
    }
    action.evidence = request.evidence?.(result)
    record('succeeded', '已完成 · ' + title)
    return result
  }
}
