import { inferenceReply, type InferenceRequest, type InferenceReply } from '@faber/protocol'
import { UserError, type ModelRoute, type Run } from '@faber/runtime'
import type { ModelProvider, Prompt } from '@faber/kernel'

type Part = Exclude<InferenceReply, { kind: 'selection' }>

export class WorkerModels {
  private routes = new Map<string, ModelRoute>()
  private defaultId?: string
  private active = new Map<string, (part: Part) => void>()
  constructor(private send: (request: InferenceRequest) => void) {}

  receive(data: unknown) {
    const result = inferenceReply.safeParse(data)
    if (!result.success) return
    const value = result.data
    if (value.kind === 'selection') {
      this.routes = new Map(value.routes.map(route => [route.ref.id, route]))
      this.defaultId = value.defaultId ?? undefined
    } else this.active.get(value.runId)?.(value)
  }

  resolve(choice: string) {
    return this.routes.get(choice === 'default' ? this.defaultId ?? '' : choice)
  }

  forRun(run?: Run, sessionId?: string): ModelProvider {
    return { generate: (prompt, signal) => this.stream(run, sessionId, prompt, signal) }
  }

  private async *stream(run: Run | undefined, sessionId: string | undefined, prompt: Prompt, signal: AbortSignal) {
    if (!run?.model || !sessionId) throw new UserError('尚未配置可用模型。请前往设置 → 模型，或输入 /help 使用本地命令。')
    const { runId, model } = run
    const queue: Part[] = []
    let wake: (() => void) | undefined
    this.active.set(runId, (part) => {
      queue.push(part)
      wake?.()
    })
    const abort = () => {
      wake?.()
      this.send({ kind: 'abort', runId })
    }
    signal.addEventListener('abort', abort, { once: true })
    try {
      signal.throwIfAborted()
      this.send({ kind: 'generate', runId, model, sessionId, ...prompt, estimatedTokens: run.context?.estimatedTokens,
        ...(run.context?.codingHistory && { codingHistory: true }) })
      for (;;) {
        if (!queue.length)
          await new Promise<void>((resolve) => {
            wake = resolve
          })
        signal.throwIfAborted()
        const item = queue.shift()
        if (item?.kind === 'end') {
          if (item.error) throw new UserError(item.error)
          return
        }
        if (item) yield item.chunk
      }
    } finally {
      signal.removeEventListener('abort', abort)
      this.active.delete(runId)
    }
  }
}
