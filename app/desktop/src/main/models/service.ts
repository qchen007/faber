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

function pause() {
  let resume!: () => void
  const ready = new Promise<void>(resolve => { resume = resolve })
  return { ready, resume }
}

export class ModelService {
  private active = new Map<string, AbortController>()
  private snapshots = new Map<string, ModelProgress>()
  private paused = new Map<string, ReturnType<typeof pause>>()
  private listeners = new Set<(value: ModelProgress) => void>()

  readonly agent: AgentRequests
  constructor(private store: ModelsStore) {
    this.agent = new AgentRequests(store)
  }

  private publish(runId: string, text: string) {
    const value = { runId, text, paused: this.paused.has(runId) }
    this.snapshots.set(runId, value)
    for (const notify of this.listeners) notify(value)
  }

  private resume(runId: string) {
    this.paused.get(runId)?.resume()
    this.paused.delete(runId)
  }

  selection(): InferenceReply {
    return { kind: 'selection', ...this.store.routes() }
  }

  async request(command: ModelCommand): Promise<ModelResponse> {
    if (command.type === 'setGenerationPaused') {
      const { runId, paused } = command
      if (!this.active.has(runId)) return { kind: 'error', message: '当前没有可控制的回复。' }
      if (paused && !this.paused.has(runId)) this.paused.set(runId, pause())
      if (!paused) this.resume(runId)
      this.publish(runId, this.snapshots.get(runId)?.text ?? '')
    } else if (command.type !== 'progress') return this.store.request(command)
    return { kind: 'progress', value: this.snapshots.get(command.runId) ?? null }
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
    this.resume(runId)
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
      const pending = this.paused.get(runId)
      if (pending) return void pending.ready.then(flush)
      reply({ kind: 'delta', runId, chunk: text.slice(sent) })
      sent = text.length
      if (!streaming) return
      this.publish(runId, text)
    }
    // Pause local consumption at a chunk boundary without restarting the provider request.
    const ready = async () => {
      while (this.paused.has(runId)) await this.paused.get(runId)?.ready
      signal.throwIfAborted()
    }
    try {
      const { connection, model } = this.store.resolve(ref)
      validateChat({ input, history })
      streaming = model.capabilities.streaming && model.parameters.streaming !== false
      const key = await this.store.key(connection)
      await ready()
      this.store.resolve(ref)
      for await (const part of generate(connection, model, { input, history }, signal, key)) {
        await ready()
        text += part
        if (!timer) timer = setTimeout(flush, 50)
      }
      clearTimeout(timer)
      await ready()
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
      this.resume(runId)
      this.active.delete(runId)
    }
  }
}
