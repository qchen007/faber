import type { SelectedSource } from '@builtin/tools/workspace/read-text'
import type { ModelRef } from '@faber/runtime/domain'
import type { ChatInput } from '@faber/adapters/models'
import type { ModelResponse } from '@faber/kernel'
import type { Challenge, Consent, Permit } from '@faber/actions'

// Only the public message beside tool calls belongs in the timeline. The final answer lives on the run.
export function turnOutput(response: ModelResponse) {
  const text = response.calls.length ? response.text.trim() : ''
  const reasoning = response.reasoning?.trim() ? response.reasoning : undefined
  const reasoned = !!(response.reasoned || reasoning)
  if (text || reasoned)
    return { text, reasoned, ...(reasoning ? { reasoning } : {}) }
}

export interface PrivateMethods {
  resolveSources: [{ sessionId: string; ids: string[] }, SelectedSource[]]
  prepare: [
    { ref: ModelRef; input: ChatInput },
    { handle: string; digest: string; url: string; model: string; estimate: number; outputTokens: number },
  ]
  generate: [{ handle: string; digest: string; permit: Permit }, ModelResponse]
  saveTarget: [string, string]
  approve: [Challenge, Consent]
}
export type PrivateRequest = {
  [K in keyof PrivateMethods]: {
    method: K
    id: string
    runId: string
    input: PrivateMethods[K][0]
  }
}[keyof PrivateMethods]
export interface PrivateReply {
  id: string
  value?: unknown
  error?: string
}

export class PrivateClient {
  private pending = new Map<string, (reply: PrivateReply) => void>()
  constructor(private send: (message: PrivateRequest) => void) {}
  receive(reply: PrivateReply) {
    this.pending.get(reply.id)?.(reply)
  }

  call<K extends keyof PrivateMethods>(
    runId: string,
    method: K,
    input: PrivateMethods[K][0],
    signal: AbortSignal,
  ) {
    return new Promise<PrivateMethods[K][1]>((resolve, reject) => {
      signal.throwIfAborted()
      const id = crypto.randomUUID()
      const cancel = () => {
        this.pending.delete(id)
        reject(signal.reason)
      }
      this.pending.set(id, (reply) => {
        signal.removeEventListener('abort', cancel)
        this.pending.delete(id)
        if (reply.error) reject(new Error(reply.error))
        else resolve(reply.value as PrivateMethods[K][1])
      })
      signal.addEventListener('abort', cancel, { once: true })
      this.send({ id, runId, method, input } as PrivateRequest)
    })
  }
}
