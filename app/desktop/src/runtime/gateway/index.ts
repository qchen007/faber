import { z } from 'zod'
import { bindDirectory } from '@faber/runtime/domain'
import { requestEnvelope, type Response } from '@faber/protocol'
import type { RuntimeHost } from '@faber/runtime'

const workerRequest = z.union([requestEnvelope, requestEnvelope.extend({ command: bindDirectory })])

// The host only knows domain operations. Reject malformed envelopes before any mutation.
export function handleRequest(host: RuntimeHost, data: unknown) {
  const request = workerRequest.safeParse(data)
  if (!request.success) return
  const { id, command } = request.data
  let result: Response
  try {
    result = host.request(command)
  } catch (error) {
    console.error('运行时请求失败', error)
    result = { kind: 'error', code: 'INTERNAL', message: '运行时处理请求失败。' }
  }
  return { id, result }
}
