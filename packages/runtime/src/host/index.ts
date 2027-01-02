import { type StartOptions, isActive, UserError, type Task, type Schedule } from '../domain'
import { RunEvents } from '../events'
import { revise } from '@faber/artifacts'
import type { Executor } from '../ports/executor'
import { sameSubmission, type HostRequest, type HostResult, type Submission } from './requests'
import type { RunStore } from '../ports/run-store'
import { workRequest, startWork } from './workbench'
import { RunManager } from './runs/run-manager'
import { markInterrupted } from './recovery'

const missing = { kind: 'error', code: 'NOT_FOUND', message: '找不到对应的任务或运行。' } as const

export class RuntimeHost {
  private readonly manager: RunManager
  private readonly events = new RunEvents()
  readonly subscribe = this.events.subscribe.bind(this.events)

  constructor(
    private readonly store: RunStore,
    private readonly executor: Executor,
    timeoutMs?: number,
  ) {
    markInterrupted(store)
    this.manager = new RunManager(store, executor, timeoutMs ?? 120_000, this.events, timeoutMs)
  }

  request(command: HostRequest): HostResult {
    switch (command.type) {
      case 'bindDirectory':
      case 'unbindWorkspace':
      case 'listTasks':
      case 'readTask':
      case 'readStepResult':
      case 'readChange':
      case 'continueTask':
      case 'reviewChange':
      case 'applyChangeSet':
      case 'inspectChange':
      case 'reverseChange':
        try {
          return workRequest(this.store, this.manager, command)
        } catch (error) {
          return { kind: 'error', code: 'CONFLICT',
            message: error instanceof UserError ? error.message : '项目操作不可用，请刷新后核对。' }
        }
      case 'exportRevision':
      case 'pause':
      case 'resume':
      case 'reconcileCall':
        try { return this.manager.control(command) }
        catch (error) {
          return { kind: 'error', code: 'CONFLICT', message: error instanceof UserError ? error.message : '操作已失效，请刷新。' }
        }
      case 'workspace': {
        const change = command.change
        if (change?.type === 'saveSchedule' && !this.canSchedule(change.schedule.command)) {
          return { kind: 'error', code: 'CONFLICT', message: '请选择可用的本地命令，并填写创建名称。' }
        }
        try {
          return { kind: 'workspace', workspace: this.store.workspace(change) }
        } catch (error) {
          if (error instanceof UserError) return { kind: 'error', code: 'CONFLICT', message: error.message }
          throw error
        }
      }
      case 'search':
        return { kind: 'matches', sessionIds: this.store.search(command.query) }
      case 'conversation':
        return { kind: 'history', entries: this.store.conversation(command.sessionId) }
      case 'describe':
        return { kind: 'description', commands: [...this.executor.suggestions], persistent: this.store.persistent }
      case 'history':
        return { kind: 'history', entries: this.store.history() }
      case 'start':
      case 'retry':
        return this.submit(command)
      case 'revisions':
      case 'revise': {
        const revisions = this.store.revisions(command.artifactId)
        const base = revisions.at(-1)
        if (!base) return { kind: 'error', code: 'NOT_FOUND', message: '找不到对应的草稿。' }
        if (command.type === 'revise') {
          if (command.baseRevisionId !== base.revisionId) {
            return { kind: 'error', code: 'CONFLICT', message: '草稿已更新，请重新打开后再编辑。' }
          }
          if (command.content !== base.content) {
            const next = revise(base, command.content)
            this.store.appendRevision(next)
            revisions.push(next)
          }
        }
        return { kind: 'revisions', revisions }
      }
      case 'read':
      case 'events':
      case 'cancel': {
        const entry = this.store.find(command.runId)
        if (!entry) return missing
        if (command.type === 'events') {
          return { kind: 'events', events: this.store.events(command.runId, command.after) }
        }
        if (command.type === 'cancel' && isActive(entry.run.status)) {
          entry.run = this.manager.cancel(entry.run)
        }
        return { kind: 'entry', entry }
      }
    }
  }

  private canSchedule(input: string) {
    return this.executor.suggestions.some(({ name }) => {
      if (name === '/help' || name === '/version') return input === name
      if (name !== '/plugin create' && name !== '/skill create') return false
      const arg = input.slice(name.length).trim()
      return input.startsWith(name + ' ') && arg.length > 0 && arg.length <= 64
    })
  }

  // The worker owns the clock. A timer only submits the stored command, never an executable.
  tick(due: (item: Schedule) => string | undefined) {
    for (const item of this.store.schedules()) {
      const slot = item.enabled && due(item)
      if (!slot || (item.lastSlot && item.lastSlot >= slot) || !this.canSchedule(item.command)) continue
      this.submit({ type: 'start', sessionId: item.id, input: item.command, requestId: crypto.randomUUID() }, slot)
    }
  }

  private submit(command: Submission, slot?: string): HostResult {
    const previous = this.store.byRequest(command.requestId)
    if (previous) {
      if (!sameSubmission(previous, command)) {
        return { kind: 'error', code: 'CONFLICT', message: '同一请求标识不能用于不同操作。' }
      }
      return { kind: 'entry', entry: previous.entry }
    }

    let retryOptions: StartOptions | undefined
    let task: Task
    if (command.type === 'retry') {
      const latest = this.store.latest(command.taskId)
      if (!latest) return missing
      if (isActive(latest.run.status)) {
        return { kind: 'error', code: 'CONFLICT', message: '任务正在运行。' }
      }
      const spec=latest.run.agent?.spec
      if (spec?.mode === 'coding') return { kind: 'error', code: 'CONFLICT', message: '请在原会话中重新发送消息。' }
      if (spec?.mode==='agent') {
        if (spec.patch || latest.run.agent?.permission === 'full' || latest.run.agent?.outcome==='unknown') {
          return {kind:'error',code:'CONFLICT',message:'请先核对写入情况，修改文件需要重新提交任务。'}
        }
        if (!command.selectionIds || command.selectionIds.length!==spec.selectionIds.length)
          return {kind:'error',code:'CONFLICT',message:'请重新选择对应数量的资料。'}
        retryOptions={...spec,selectionIds:command.selectionIds}
      } else if(command.selectionIds) return {kind:'error',code:'CONFLICT',message:'此任务不接受资料。'}
      task = latest.task
    } else {
      task = { taskId: crypto.randomUUID(), sessionId: command.sessionId, input: command.input, createdAt: Date.now() }
    }
    try {
      const options = command.type === 'start' ? command.options : retryOptions
      if (options?.mode === 'coding')
        return startWork(this.store, this.manager, task, command.requestId, options, options)
      // Local commands and explicitly selected attachments have their own execution paths.
      if (options?.mode !== 'agent' && !task.input.trimStart().startsWith('/')) {
        const chat = this.store.chatState(task.sessionId)
        const projectId = chat ? chat.projectId : options?.initialProjectId
        if (projectId) {
          if (command.type === 'retry')
            throw new UserError('会话现已关联项目，请重新发送消息以读取当前目录。')
          const binding = this.store.work?.binding(projectId)
          if (!binding) throw new UserError('项目未绑定目录，请在项目页绑定文件夹后再发送。')
          if (!this.executor.agent) throw new UserError('项目 Agent 未启用，无法读取项目。')
          const preferences = chat?.preferences ?? options?.initialPreferences
          const route = this.executor.currentModel?.(preferences?.model ?? 'default')
          if (!route) throw new UserError('请为项目选择可用的模型。')
          return startWork(this.store, this.manager, task, command.requestId, options, {
            bindingId: binding.bindingId, generation: binding.generation, modelId: route.ref.id,
          })
        }
      }
      const entry = this.manager.enqueue(task, command.requestId, command.type, slot,
        options)
      return { kind: 'entry', entry }
    } catch (error) {
      if (error instanceof UserError) return { kind: 'error', code: 'CONFLICT', message: error.message }
      throw error
    }
  }
}
