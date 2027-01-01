import type { HostRequest, HostResult } from '../requests'
import {
  agentRun,
  isActive,
  type AgentRun,
  type Progress,
  type StepRecord,
  transition,
  UserError,
  type Run,
  type StartOptions,
  type CodingSpec,
  type WorkOperation,
  type Task,
} from '../../domain'
import { preparePrompt } from './context'
import { firstRevision, preview, type Revision } from '@faber/artifacts'
import { ActionError } from '@faber/actions'
import type { Executor, PromptHistory } from '../../ports/executor'
import type { RunEvents } from '../../events'
import type { RecordEntry, RunStore } from '../../ports/run-store'

export class RunManager {
  private readonly active = new Map<string, AbortController>()

  private readonly paused = new Map<string, () => void>()
  private blocked = false

  constructor(
    private readonly store: RunStore,
    private readonly executor: Executor,
    private readonly timeoutMs: number,
    private readonly events: RunEvents,
    private readonly agentTimeoutMs = 300_000,
  ) {}

  enqueue(
    task: Task,
    requestId: string,
    operation: 'start' | 'retry',
    slot?: string,
    options?: StartOptions,
    exporting?: Revision,
    coding?: { spec: CodingSpec; command?: WorkOperation },
  ) {
    if (this.blocked) throw new UserError('存储异常，已暂停新任务。请恢复存储后重新启动。')
    const previous = operation === 'retry' ? this.store.latest(task.taskId)?.run : undefined
    const spec: AgentRun['spec'] | undefined = coding
      ? coding.spec
      : exporting
        ? { mode: 'export', artifactId: exporting.artifactId, revisionId: exporting.revisionId }
        : options?.mode === 'agent'
          ? {
              mode: 'agent',
              selectionIds: options.selectionIds,
              deliverable: options.deliverable,
              allowPartial: options.allowPartial,
              patch: options.patch,
              check: options.check,
            }
          : previous?.agent?.spec
    const chat = spec && this.store.chatState(task.sessionId)
    const preferences = chat?.preferences ?? options?.initialPreferences
    const permission = preferences?.permission ?? (spec?.mode === 'coding' || chat?.projectId || options?.initialProjectId ? 'project' : 'read')
    if (spec?.mode === 'agent' && (spec.patch || spec.check) && permission !== 'full')
      throw new UserError('修改或检查所选附件需要完全权限。')
    if (spec && !this.executor.agent) throw new UserError('Agent 功能未启用。')
    if (spec?.mode === 'export' && !exporting) throw new UserError('请核对目标后从指定修订重新导出。')
    const planning = coding && ['work', 'continue'].includes(coding.spec.purpose)
    const { model, context, history } =
      exporting || (coding && !planning)
        ? { model: undefined, context: undefined, history: [] }
        : preparePrompt(this.store, this.executor, task, coding ? undefined : previous,
            coding?.command?.type === 'continueTask' ? { single: coding.command.single } : options, coding?.spec)
    if (planning && !model) throw new UserError('请选择支持工具调用的模型。')
    if (spec?.mode === 'agent' && !model) throw new UserError('请选择支持工具调用的模型。')
    const run: Run = {
      ...(spec && {
        agent: {
          spec,
          ...(spec.mode !== 'export' && { permission }),
          turn: 0,
          controlVersion: 0,
          tokens: 0,
          tools: 0,
          detail: '等待执行',
          phase: 'planning' as const,
          deadlineAt: Date.now() + Math.min(this.agentTimeoutMs, 300_000),
        },
      }),
      ...(model && { model }),
      ...(context && { context }),
      runId: crypto.randomUUID(),
      taskId: task.taskId,
      status: 'queued',
      sequence: 1,
      text: '',
      updatedAt: Date.now(),
    }
    const entry = { task, run }
    this.write(
      () => this.store.insert(entry, requestId, operation, slot, options, coding?.command),
      () => this.store.byRequest(requestId)?.entry.run.runId === run.runId,
    )
    this.events.publish(run)
    queueMicrotask(() => {
      void this.execute(entry, { sessionId: task.sessionId, history }, exporting).catch((error) =>
        console.error('运行状态写入失败', error),
      )
    })
    return entry
  }

  cancel(run: Run) {
    return this.stop(run, 'cancelled', '已取消运行。')
  }

  // Retry only synchronous storage writes. Committed dispatches with a lost ACK must not be replayed.
  private write(save: () => void, committed: () => boolean, dispatch = false) {
    for (let i = 0; ; i++) {
      try {
        save()
        return
      } catch (error) {
        if (error instanceof UserError) throw error
        if (committed()) {
          if (dispatch) throw new UserError('派发确认丢失，请核对操作。')
          return
        }
        if (i >= 1) {
          this.blocked = true
          throw new UserError('存储异常，已暂停派发。请恢复存储后重新启动。')
        }
      }
    }
  }

  private commit(run: Run, revision?: Revision, record?: StepRecord) {
    this.write(
      () => this.store.update(run, revision, record),
      () => {
        const other = this.store.find(run.runId)?.run
        return (
          other?.sequence === run.sequence &&
          other.status === run.status &&
          other.text === run.text &&
          JSON.stringify(other.agent) === JSON.stringify(run.agent && agentRun.parse(run.agent))
        )
      },
      record?.action?.state === 'dispatchCommitted',
    )
  }

  private report(id: string, progress: Progress, record?: StepRecord) {
    const current = this.store.find(id)?.run
    if (!current?.agent) throw new UserError('找不到运行。')
    const receipt =
      record?.action &&
      ['succeeded', 'failed', 'notExecuted', 'unknown', 'reviewed'].includes(record.action.state)
    if (!receipt && (this.blocked || !isActive(current.status))) throw new UserError('本次运行已停止。')
    const agent = { ...current.agent, ...progress }
    if (!isActive(current.status)) agent.phase = 'closed'
    if (current.agent.phase === 'paused' && record?.control?.type !== 'resume') {
      if (record?.action?.state === 'dispatchCommitted') throw new UserError('已暂停。')
      agent.phase = 'paused'
    }
    const next = { ...current, sequence: current.sequence + 1, updatedAt: Date.now(), agent }
    try {
      this.commit(next, undefined, record)
    } catch (error) {
      if (
        record?.action?.state === 'dispatchCommitted' &&
        this.store.action?.(id, record.action.callId)?.state === 'dispatchCommitted'
      ) {
        this.report(
          id,
          { detail: '登记结果待核对', outcome: 'unknown' },
          { action: { ...record.action, state: 'unknown' } },
        )
      }
      throw error
    }
    this.events.publish(next)
    return next
  }

  control(
    command: Extract<HostRequest, { type: 'exportRevision' | 'pause' | 'resume' | 'reconcileCall' }>,
  ): HostResult {
    if (command.type === 'exportRevision') {
      const prev = this.store.byRequest(command.requestId)
      if (prev) {
        const spec = prev.entry.run.agent?.spec
        if (
          spec?.mode !== 'export' ||
          spec.artifactId !== command.artifactId ||
          spec.revisionId !== command.revisionId
        )
          throw new UserError('请求标识冲突。')
        return { kind: 'entry', entry: prev.entry }
      }
      const revision = this.store
        .revisions(command.artifactId)
        .find((r) => r.revisionId === command.revisionId)
      const source = revision && this.store.find(revision.runId)
      if (!source || !revision) throw new UserError('修订不存在。')
      const task = {
        taskId: crypto.randomUUID(),
        sessionId: source.task.sessionId,
        createdAt: Date.now(),
        input: '导出草稿 v' + revision.version,
      }
      return {
        kind: 'entry',
        entry: this.enqueue(task, command.requestId, 'start', undefined, undefined, revision),
      }
    }
    const entry = this.store.find(command.runId)
    const agent = entry?.run.agent
    if (!entry || !agent) throw new UserError('找不到 Agent 运行。')
    if (command.type === 'reconcileCall') {
      const call = this.store.action?.(command.runId, command.callId)
      if (!call || !this.executor.reconcile || call.state !== 'unknown')
        throw new UserError('没有可核对的调用。')
      const action = this.executor.reconcile(call)
      if (action.state !== 'unknown')
        entry.run = this.report(
          command.runId,
          {
            detail:
              action.state === 'reviewed' ? '已人工核对，未自动验证写入结果' : '已核对 ' + action.operation,
            outcome: 'reviewed',
          },
          { action },
        )
      return { kind: 'entry', entry }
    }
    const previous = this.store.control?.(command.requestId)
    if (previous) {
      if (
        previous.runId !== command.runId ||
        previous.expected !== command.expectedControlVersion ||
        previous.operation !== command.type
      )
        throw new UserError('请求标识冲突。')
      return { kind: 'entry', entry }
    }
    const pause = command.type === 'pause'
    if (
      entry.run.status !== 'running' ||
      command.expectedControlVersion !== agent.controlVersion ||
      pause === (agent.phase === 'paused') ||
      agent.deadlineAt <= Date.now()
    )
      throw new UserError('控制请求已过期。')
    entry.run = this.report(
      command.runId,
      {
        phase: pause ? 'paused' : 'planning',
        detail: pause ? '已暂停' : '继续执行',
        controlVersion: agent.controlVersion + 1,
      },
      { control: command },
    )
    if (!pause) this.paused.get(command.runId)?.()
    return { kind: 'entry', entry }
  }

  private async ready(id: string, signal: AbortSignal) {
    signal.throwIfAborted()
    while (this.store.find(id)?.run.agent?.phase === 'paused') {
      await new Promise<void>((resolve) => {
        const prev = this.paused.get(id)
        this.paused.set(id, () => {
          this.paused.delete(id)
          prev?.()
          resolve()
        })
      })
      signal.throwIfAborted()
    }
    if (this.blocked) throw new UserError('存储异常，已停止执行。')
  }

  private stop(run: Run, status: 'cancelled' | 'failed', message: string) {
    const latest = this.store.find(run.runId)?.run ?? run
    if (!isActive(latest.status)) return latest
    const next = transition(latest, status, message)
    this.active.get(run.runId)?.abort()
    this.active.delete(run.runId)
    this.paused.get(run.runId)?.()
    this.commit(next)
    this.events.publish(next)
    return next
  }

  private async execute({ task, run }: RecordEntry, prompt: PromptHistory, revision?: Revision) {
    if (this.store.find(run.runId)?.run.status !== 'queued') return
    const running = transition(run, 'running')
    this.commit(running)
    const controller = new AbortController()
    this.active.set(run.runId, controller)
    const timer = setTimeout(
      () => {
        if (!controller.signal.aborted) {
          try {
            this.stop(running, 'failed', '任务已超过运行时限。')
          } catch {
            console.error('无法写入超时状态。')
          }
        }
      },
      run.agent ? Math.max(1, run.agent.deadlineAt - Date.now()) : this.timeoutMs,
    )
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    this.events.publish(running)

    let result: Run
    let initial: Revision | undefined
    try {
      const route = run.agent && running.model ? this.executor.currentModel?.(running.model.id) : undefined
      const output = run.agent
        ? await this.executor.agent!(task.input, {
            run: running,
            prompt,
            signal: controller.signal,
            revision,
            outputTokens: run.agent.spec.mode === 'coding'
              ? route?.projectOutputTokens ?? route?.outputTokens
              : route?.outputTokens,
            controlVersion: () => this.store.find(run.runId)?.run.agent?.controlVersion ?? -1,
            ready: () => this.ready(run.runId, controller.signal),
            report: (progress, record) => this.report(run.runId, progress, record),
          })
        : await this.executor.execute(task.input, controller.signal, running, prompt)
      if (run.agent) await this.ready(run.runId, controller.signal)
      if (controller.signal.aborted) return
      if (typeof output !== 'string') initial = firstRevision(run.runId, output)
      const text = typeof output === 'string' ? output : preview(output)
      if (!text.trim()) throw new UserError('执行结束但未返回内容。')
      result = transition(this.store.find(run.runId)!.run, 'completed', text)
    } catch (error) {
      if (controller.signal.aborted) return
      initial = undefined
      const safe = error instanceof UserError || error instanceof ActionError
      result = transition(
        this.store.find(run.runId)!.run,
        this.store.find(run.runId)?.run.agent?.outcome === 'unknown' ? 'interrupted' : 'failed',
        safe ? error.message : '任务执行失败。',
      )
    } finally {
      clearTimeout(timer)
      this.active.delete(run.runId)
    }
    // Cancellation can win while a provider is still resolving.
    if (!controller.signal.aborted) {
      try {
        this.commit(result, initial)
      } catch (error) {
        if (!initial) throw error
        // A rolled-back draft cannot leave the run marked completed.
        result = transition(this.store.find(run.runId)!.run, 'failed', '未能保存草稿。')
        this.store.update(result)
      }
      this.events.publish(result)
    }
  }
}
