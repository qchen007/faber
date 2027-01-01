import { prepareRequest, sendAgent, type ChatInput } from '@faber/adapters/models'
import { fingerprint, type Permit } from '@faber/actions'
import type { ModelRef } from '@faber/runtime/domain'
import type { ModelsStore } from './store'

type Prepared = ReturnType<typeof prepareRequest> & {
  ref: ModelRef
  digest: string
  handle: string
  expiresAt: number
}

export class AgentRequests {
  private pending = new Map<string, Prepared>()
  private active = new Map<string, AbortController>()
  constructor(
    private store: Pick<ModelsStore, 'resolve' | 'key'>,
    private progress?: (runId: string, text: string) => void,
  ) {}

  prepare(runId: string, ref: ModelRef, input: ChatInput) {
    const { model, connection } = this.store.resolve(ref)
    const request = prepareRequest(connection, model, input)
    const digest = fingerprint(JSON.stringify([ref, request.url, request.body]))
    const handle = crypto.randomUUID()
    this.pending.set(runId, { ...request, ref, digest, handle, expiresAt: Date.now() + 120_000 })
    return {
      handle,
      digest,
      url: request.url,
      model: model.modelId,
      estimate: request.estimate,
      outputTokens: request.outputTokens,
    }
  }
  async send(runId: string, handle: string, digest: string, permit: Permit) {
    const item = this.pending.get(runId)
    if (!item || this.active.has(runId) || item.handle !== handle || item.digest !== digest)
      throw new Error('模型请求已失效。')
    this.pending.delete(runId)
    const ctrl = new AbortController()
    this.active.set(runId, ctrl)
    try {
      const key = await this.store.key(this.store.resolve(item.ref).connection)
      ctrl.signal.throwIfAborted()
      this.store.resolve(item.ref)
      if (Date.now() >= Math.min(item.expiresAt, permit.expiresAt)) throw new Error('模型请求已过期。')
      const reply = await sendAgent(item, ctrl.signal, key)
      // Only the public, short message accompanying a tool call. Never stream arguments or reasoning.
      if (reply.calls.length && !ctrl.signal.aborted) {
        const text = reply.text.trim()
        this.progress?.(runId, /^[^<>{}`\p{Cc}\p{Cf}]{1,180}$/u.test(text) ? text : '')
      }
      return reply
    } finally {
      this.active.delete(runId)
    }
  }
  clear(id: string) {
    this.pending.delete(id)
    this.active.get(id)?.abort()
  }
  close() {
    this.pending.clear()
    for (const id of this.active.keys()) this.clear(id)
  }
}
