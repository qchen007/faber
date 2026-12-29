import { inferenceReply, type InferenceRequest, type InferenceReply } from '@faber/protocol'
import { UserError, type ModelRef, type Run } from '@faber/runtime'
import type { ModelProvider } from '@faber/kernel'

type Part = Exclude<InferenceReply, { kind: 'selection' }>

export class WorkerModels {
  selected?: ModelRef
  private active = new Map<string, (part: Part) => void>()
  constructor(private send: (request: InferenceRequest) => void) {}

  receive(data: unknown) {
    const result = inferenceReply.safeParse(data)
    if (!result.success) return
    const value = result.data
    if (value.kind === 'selection') this.selected = value.model
    else this.active.get(value.runId)?.(value)
  }

  forRun(run?: Run): ModelProvider {
    return { generate: (input, signal) => this.stream(run, input, signal) }
  }

  private async *stream(run: Run | undefined, input: string, signal: AbortSignal) {
    if (!run?.model) throw new UserError('尚未配置可用模型。请前往设置 → 模型，或输入 /help 使用本地命令。')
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
      this.send({ kind: 'generate', runId, model, input })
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
