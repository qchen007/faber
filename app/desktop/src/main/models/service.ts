import { AgentRequests } from './agent-request'
import { ActionError, authorizeChat, type Decision, type OutboundTarget } from '@faber/actions'
import { generate, ProviderError } from '@faber/adapters/models'
import type { ModelRef } from '@faber/runtime/domain'
import type {
  InferenceReply,
  InferenceRequest,
  ModelCommand,
  ModelProgress,
  ModelResponse,
} from '@faber/protocol'
import type { ModelsStore } from './store'

export class ModelService {
  private grants = new Map<string, { revision: number; sessions: Set<string> }>()
  private active = new Map<string, AbortController>()
  private snapshots = new Map<string, string>()
  private listeners = new Set<(value: ModelProgress) => void>()

  readonly agent: AgentRequests
  constructor(
    private store: ModelsStore,
    private decide: (target: OutboundTarget) => Promise<Decision>,
  ) { this.agent = new AgentRequests(store) }

  selection(): InferenceReply {
    return { kind: 'selection', ...this.store.routes() }
  }

  forget(sessionId: string) {
    for (const grant of this.grants.values()) grant.sessions.delete(sessionId)
  }

  private rememberHistory(ref: ModelRef, sessionId: string) {
    this.store.resolve(ref)
    const old = this.grants.get(ref.connectionId)
    const sessions = old?.revision === ref.revision ? old.sessions : new Set<string>()
    sessions.add(sessionId)
    this.grants.set(ref.connectionId, { revision: ref.revision, sessions })
  }

  async request(command: ModelCommand): Promise<ModelResponse> {
    if (command.type !== 'progress') {
      const response = await this.store.request(command)
      if (response.kind === 'catalog') {
        for (const [id, grant] of this.grants) {
          const connection = response.catalog.connections.find(item => item.id === id)
          if (connection?.revision !== grant.revision || !grant.sessions.size) this.grants.delete(id)
          else connection.historyApproved = true
        }
      }
      return response
    }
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
    this.grants.clear()
    for (const id of this.active.keys()) this.clear(id)
    this.snapshots.clear()
  }

  async handle(request: InferenceRequest, reply: (value: InferenceReply) => void) {
    const { runId } = request
    if (request.kind === 'abort') return this.clear(runId)
    if (this.active.has(runId)) return
    const { model: ref, input, history, sessionId, estimatedTokens } = request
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
      const grant = this.grants.get(ref.connectionId)
      const allowed = grant?.revision === ref.revision && grant.sessions.has(sessionId)
      streaming = model.capabilities.streaming && model.parameters.streaming !== false
      await authorizeChat(
        { input, history },
        signal,
        {
          name: connection.name,
          model: model.modelId,
          url: connection.baseUrl,
          approved: !request.codingHistory && (allowed || (!history.length && approved)),
          ...(request.codingHistory && { codingHistory: true }),
          historyTurns: history.length,
          estimatedTokens,
        },
        this.decide,
        async () => history.length ? this.rememberHistory(ref, sessionId) : this.store.remember(ref),
      )
      const key = await this.store.key(this.store.resolve(ref).connection)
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
