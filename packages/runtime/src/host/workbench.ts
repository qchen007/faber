import {
  isActive,
  UserError,
  type StartOptions,
  type Task,
  type WorkCommand,
  type BindDirectory,
  type CodingSpec,
} from '../domain'
import type { RunStore } from '../ports/run-store'
import type { HostResult } from './requests'
import type { RunManager } from './runs/run-manager'

function available(store: RunStore) {
  if (!store.work) throw new UserError('项目目录不可用。')
  return store.work
}
export function startWork(
  store: RunStore,
  manager: RunManager,
  task: Task,
  requestId: string,
  options: StartOptions | undefined,
  target: Pick<CodingSpec, 'bindingId' | 'generation' | 'modelId'>,
): HostResult {
  const work = available(store)
  if (work.active()) throw new UserError('已有项目任务运行中。')
  work.root(target)
  const projectId = work.project(target.bindingId)
  const chat = store.chatState(task.sessionId)
  if (
    (chat && chat.projectId !== projectId) ||
    (options?.initialProjectId && options.initialProjectId !== projectId)
  )
    throw new UserError('会话与目录所属项目不一致，请重新选择项目。')
  if (store.schedules().some((item) => item.id === task.sessionId))
    throw new UserError('定时任务不能使用项目工具。')
  if (task.input.startsWith('/')) throw new UserError('请使用本地命令入口。')
  const { bindingId, generation, modelId } = target
  const spec: CodingSpec = {
    mode: 'coding',
    bindingId,
    generation,
    intent: options?.mode === 'coding' ? options.intent : 'auto',
    acceptance: options?.mode === 'coding' ? options.acceptance : '',
    modelId,
    purpose: 'work',
    changeId: null,
  }
  return {
    kind: 'entry',
    entry: manager.enqueue(task, requestId, 'start', undefined, options, undefined, { spec }),
  }
}

export function workRequest(store: RunStore, manager: RunManager, cmd: WorkCommand | BindDirectory): HostResult {
  const work = available(store)
  const board = (id: string, bindingOnly = false): HostResult => ({
    kind: 'board',
    binding: work.binding(id),
    entries: bindingOnly ? [] : work.tasks(id).map((key) => store.latest(key)!),
  })
  switch (cmd.type) {
    case 'listTasks':
      return board(cmd.projectId, cmd.bindingOnly)
    case 'bindDirectory':
      return { kind: 'board', binding: work.bind(cmd.projectId, cmd.root), entries: [] }
    case 'unbindWorkspace': {
      const id = work.project(cmd.bindingId)
      work.unbind(cmd.bindingId, cmd.generation)
      return board(id)
    }
    case 'readChange':
      return { kind: 'change', change: work.change(cmd.taskId, cmd.changeId) }
    case 'readStepResult':
      return { kind: 'stepResult', result: work.stepResult(cmd.runId, cmd.sequence) }
  }
  const taskId = cmd.taskId
  const latest = store.latest(taskId)
  const old = latest?.run.agent?.spec
  if (!latest || old?.mode !== 'coding') throw new UserError('未找到项目任务。')
  const read = (): HostResult => ({
    kind: 'work',
    entries: work.runs(taskId).map((key) => store.find(key)!),
    detail: work.detail(taskId),
  })
  if (cmd.type === 'readTask') return read()
  const prev = work.previous(cmd)
  if (prev) return cmd.type === 'reviewChange' ? read() : { kind: 'entry', entry: store.find(prev)! }
  const chat = store.chatState(latest.task.sessionId)
  if (chat?.projectId !== work.project(old.bindingId))
    throw new UserError('此任务不属于当前项目，请将会话移回原项目。')
  if (chat.preferences?.permission === 'read' &&
      (cmd.type === 'applyChangeSet' || cmd.type === 'reverseChange' ||
       (cmd.type === 'reviewChange' && cmd.decision === 'accepted')))
    throw new UserError('当前会话仅可查看，无法修改项目文件。')
  if (store.hasActivePrompt(latest.task.sessionId)) throw new UserError('请等待当前会话运行结束。')
  const detail = work.detail(taskId)
  const version = detail.versions.at(-1)
  if (
    isActive(latest.run.status) ||
    cmd.fromRunId !== latest.run.runId ||
    cmd.changeId !== (version?.changeId ?? null)
  )
    throw new UserError('任务或候选已变化，请刷新后重新审查。')
  const writes = detail.receipts.filter((x) => x.changeId === cmd.changeId)
  const pending = writes.some((x) => ['unknown', 'dispatchCommitted'].includes(x.state))
  const applied = writes.some((x) => ['succeeded', 'reviewed'].includes(x.state))
  if (cmd.type !== 'inspectChange' && (pending || detail.decision === 'discarded'))
    throw new UserError('先核对写入，或重新创建已丢弃的任务。')
  if (applied && !['inspectChange', 'reverseChange'].includes(cmd.type))
    throw new UserError('该版本已执行写入，请先核对磁盘。')
  if (cmd.type === 'reviewChange') {
    if (cmd.reviewId !== detail.reviewId) throw new UserError('审查决定已更新，请重新确认。')
    work.root(old)
    work.review(cmd)
    return read()
  }
  if (work.active()) throw new UserError('已有项目任务运行中。')
  work.root(old)
  if (cmd.type === 'applyChangeSet') {
    if (!store.persistent) throw new UserError('临时模式只预览。请启用本机历史以保留写入回执。')
    if (detail.decision !== 'accepted') throw new UserError('请先审查并接受此版本。')
  }
  if (cmd.type === 'reverseChange' && (!applied || version?.reverse))
    throw new UserError('没有可撤销的写入。')
  if (
    cmd.type === 'continueTask' &&
    (version?.reverse || !detail.checkpoint || detail.checkpoint.changeId !== cmd.changeId)
  )
    throw new UserError('没有与当前候选一致的已闭合检查点，请重新创建任务。')
  const purpose = (
    {
      applyChangeSet: 'apply',
      continueTask: 'continue',
      inspectChange: 'inspect',
      reverseChange: 'reverse',
    } as const
  )[cmd.type]
  const spec: CodingSpec = {
    ...old,
    ...(cmd.type === 'continueTask' && cmd.modelId && { modelId: cmd.modelId }),
    purpose,
    fromRunId: cmd.fromRunId,
    changeId: cmd.changeId,
    feedback: cmd.type === 'continueTask' ? cmd.feedback : undefined,
  }
  return {
    kind: 'entry',
    entry: manager.enqueue(latest.task, cmd.requestId, 'retry', undefined, undefined, undefined, {
      spec,
      command: cmd,
    }),
  }
}
