import { ActionError, authorizeChat, type Decision, type OutboundTarget } from '@faber/actions'
import { generate, ProviderError } from '@faber/adapters/models'
import type {
  InferenceReply,
  InferenceRequest,
  ModelCommand,
  ModelProgress,
  ModelResponse,
} from '@faber/protocol'
import type { ModelsStore } from './store'

export class ModelService {
  private active = new Map<string, AbortController>()
  private snapshots = new Map<string, string>()
  private listeners = new Set<(value: ModelProgress) => void>()

  constructor(
    private store: ModelsStore,
    private decide: (target: OutboundTarget) => Promise<Decision>,
  ) {}

  selection(): InferenceReply {
    return { kind: 'selection', model: this.store.selection() }
  }

  async request(command: ModelCommand): Promise<ModelResponse> {
    if (command.type !== 'progress') return this.store.request(command)
    const text = this.snapshots.get(command.runId)
    return { kind: 'progress', value: text ? { runId: command.runId, text } : null }
  }

  subscribe(listener: (value: ModelProgress) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  clear(runId: string) {
    this.active.get(runId)?.abort()
    this.active.delete(runId)
    this.snapshots.delete(runId)
  }

  close() {
    for (const id of this.active.keys()) this.clear(id)
    this.snapshots.clear()
  }

  async handle(request: InferenceRequest, reply: (value: InferenceReply) => void) {
    const { runId } = request
    if (request.kind === 'abort') return this.clear(runId)
    if (this.active.has(runId)) return
    const { model: ref, input } = request
    const controller = new AbortController()
    const { signal } = controller
    this.active.set(runId, controller)
    let text = ''
    let sent = 0
    let streaming = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      timer = undefined
      if (signal.aborted || text.length === sent) return
      reply({ kind: 'delta', runId, chunk: text.slice(sent) })
      sent = text.length
      if (!streaming) return
      this.snapshots.set(runId, text)
      for (const notify of this.listeners) notify({ runId, text })
    }
    try {
      const { connection, model, approved } = this.store.resolve(ref)
      streaming = model.capabilities.streaming && model.parameters.streaming !== false
      await authorizeChat(
        input,
        signal,
        {
          name: connection.name,
          model: model.modelId,
          url: connection.baseUrl,
          approved,
        },
        this.decide,
        () => this.store.remember(ref),
      )
      const key = await this.store.key(this.store.resolve(ref).connection)
      signal.throwIfAborted()
      this.store.resolve(ref)
      for await (const part of generate(connection, model, input, signal, key)) {
        text += part
        if (!timer) timer = setTimeout(flush, 50)
      }
      clearTimeout(timer)
      flush()
      if (!signal.aborted) reply({ kind: 'end', runId })
    } catch (cause) {
      if (!signal.aborted)
        reply({
          kind: 'end',
          runId,
          error:
            cause instanceof ProviderError || cause instanceof ActionError
              ? cause.message
              : '模型调用失败，请检查连接配置。',
        })
    } finally {
      clearTimeout(timer)
      this.active.delete(runId)
    }
  }
}
