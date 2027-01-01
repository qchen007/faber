import { AgentRequests } from './agent-request'
import { ActionError, validateChat } from '@faber/actions'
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

  readonly agent: AgentRequests
  constructor(private store: ModelsStore) {
    this.agent = new AgentRequests(store, (runId, text) => this.publish(runId, text))
  }

  private publish(runId: string, text: string) {
    if ((this.snapshots.get(runId) ?? '') === text) return
    this.snapshots.set(runId, text)
    for (const notify of this.listeners) notify({ runId, text })
  }

  selection(): InferenceReply {
    return { kind: 'selection', ...this.store.routes() }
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
    this.agent.clear(runId)
    this.active.get(runId)?.abort()
    this.active.delete(runId)
    this.snapshots.delete(runId)
  }

  close() {
    this.agent.close()
    for (const id of this.active.keys()) this.clear(id)
    this.snapshots.clear()
  }

  async handle(request: InferenceRequest, reply: (value: InferenceReply) => void) {
    const { runId } = request
    if (request.kind === 'abort') return this.clear(runId)
    if (this.active.has(runId)) return
    const { model: ref, input, history } = request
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
      this.publish(runId, text)
    }
    try {
      const { connection, model } = this.store.resolve(ref)
      validateChat({ input, history })
      streaming = model.capabilities.streaming && model.parameters.streaming !== false
      const key = await this.store.key(connection)
      signal.throwIfAborted()
      this.store.resolve(ref)
      for await (const part of generate(connection, model, { input, history }, signal, key)) {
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
