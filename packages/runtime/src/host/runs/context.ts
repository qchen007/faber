import {
  defaultChatPreferences,
  UserError,
  type CodingSpec,
  type Run,
  type StartOptions,
  type Task,
} from '../../domain'
import type { Executor, PromptHistory } from '../../ports/executor'
import type { RunStore } from '../../ports/run-store'

interface Prepared extends Pick<Run, 'model' | 'context'> {
  history: PromptHistory['history']
}

// Plan before insertion so the queued event, model, and history references commit together.
export function preparePrompt(
  store: RunStore,
  executor: Executor,
  task: Task,
  previous?: Run,
  options?: StartOptions,
  coding?: CodingSpec,
): Prepared {
  const { sessionId, input } = task
  if (!coding && input.trimStart().startsWith('/')) return { history: [] }
  if (store.hasActivePrompt(sessionId)) throw new UserError('当前聊天正在生成回复，请稍后再发送。')
  const state = store.chatState(sessionId)
  const prefs = state?.preferences ?? options?.initialPreferences ?? defaultChatPreferences
  const afterTaskId = state?.contextStartTaskId
  const afterRunId = state?.contextStartRunId
  if (prefs.model === 'local') throw new UserError('此会话仅使用本地命令，请先选择模型。')
  if (previous?.model) {
    const { model, context } = previous
    if (
      afterTaskId !== context?.afterTaskId ||
      afterRunId !== context?.afterRunId ||
      (!prefs.contextEnabled && context?.sourceRunIds.length)
    ) {
      throw new UserError('上下文范围已变化，请使用当前设置重新发送。')
    }
    const history = (context?.sourceRunIds ?? []).map((id) => {
      const source = store.find(id)
      if (
        !source?.run.model ||
        source.task.sessionId !== sessionId ||
        source.task.taskId === task.taskId ||
        source.run.status !== 'completed' ||
        source.task.input.trimStart().startsWith('/')
      ) {
        throw new UserError('原上下文已不可用，请重新发送。')
      }
      const spec = source.run.agent?.spec
      if (spec?.mode === 'coding') {
        if (
          !context?.codingHistory ||
          !state?.projectId ||
          store.work?.binding(state.projectId)?.bindingId !== spec.bindingId
        )
          throw new UserError('原项目上下文已变化，请重新发送。')
        return { user: spec.feedback || source.task.input, assistant: source.run.text }
      }
      return { user: source.task.input, assistant: source.run.text }
    })
    return { model, context, history }
  }
  if (coding && executor.projectToolsEnabled?.() === false)
    throw new UserError('项目工具已停用，无法读取项目。请启用项目工具后再发送。')
  if (!executor.currentModel) return { history: [] }
  if (previous) throw new UserError('原任务没有绑定模型，请重新发送。')
  const route = executor.currentModel(coding?.modelId ?? prefs.model)
  if (coding && !route?.tools) throw new UserError('请选择支持工具调用的 Chat Completions 模型。')
  if (!route) throw new UserError('模型已停用或不可用，请重新选择模型，或输入 / 使用本地命令。')
  const single = options?.single || !prefs.contextEnabled
  const code = new Set<string>()
  function* candidates() {
    if (single) return
    for (const item of store.contextTurns(sessionId, afterTaskId, afterRunId)) {
      if (item.coding) code.add(item.runId)
      yield item
    }
  }
  const text = coding ? [input, coding.acceptance, coding.feedback].filter(Boolean).join('\n') : input
  const limits = coding && route.projectOutputTokens ? { ...route, outputTokens: route.projectOutputTokens } : route
  const plan = executor.planContext?.(text, candidates(), limits)
  if (!plan) throw new UserError('当前输入和预留输出超过上下文预算，请缩短输入或调整模型设置。')
  return {
    model: route.ref,
    history: plan.history,
    context: {
      version: 1,
      mode: single ? 'single' : 'history',
      afterTaskId,
      afterRunId,
      ...plan.snapshot,
      ...(plan.snapshot.sourceRunIds.some((id) => code.has(id)) && { codingHistory: true }),
    },
  }
}
