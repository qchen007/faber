import { z } from 'zod'
import { frames, json } from './index'
import { ProviderError } from '../providers/remote/request'

const delta = z.object({
  content: z.string().nullish(),
  reasoning_content: z.unknown().optional(),
  tool_calls: z
    .array(
      z.object({
        id: z.string().optional(),
        type: z.literal('function').optional(),
        index: z.int().min(0).max(3).optional(),
        function: z.object({ name: z.string().optional(), arguments: z.string().optional() }),
      }),
    )
    .max(4)
    .optional(),
})
const packet = z.object({
  id: z.string().optional(),
  error: z.never().optional(),
  choices: z
    .array(
      z.object({
        index: z.literal(0).optional(),
        delta: delta.optional(),
        message: delta.optional(),
        finish_reason: z.enum(['stop', 'tool_calls']).nullish(),
      }),
    )
    .max(1),
  usage: z.object({
    total_tokens: z.int().nonnegative(),
    completion_tokens_details: z.object({ reasoning_tokens: z.number().nullish() }).nullish(),
  }).nullish(),
})
function invalid(): never {
  throw new ProviderError('响应不完整或工具调用格式异常，已阻止执行。')
}

const REASONING_LIMIT = 64_000
const REASONING_TRUNCATED = '\n…（深度思考内容过长，已截断）'

export async function aggregate(response: Response, stream: boolean, key?: string) {
  const streaming = stream && !response.headers.get('content-type')?.includes('application/json')
  const calls = new Map<number, { id: string; name: string; arguments: string }>()
  let reasoned = false
  let reasoning = ''
  let truncated = false
  let text = '',
    finish: string | undefined,
    usage: number | undefined,
    responseId: string | undefined
  function accept(value: unknown) {
    const parsed = packet.safeParse(value)
    if (!parsed.success) invalid()
    const data = parsed.data
    if (responseId && data.id && responseId !== data.id) invalid()
    responseId ??= data.id
    usage = data.usage?.total_tokens ?? usage
    if ((data.usage?.completion_tokens_details?.reasoning_tokens ?? 0) > 0) reasoned = true
    const chunk = data.choices[0]
    if (!chunk && data.usage) return
    if (!chunk || finish) invalid()
    const msg = streaming ? chunk.delta : chunk.message
    if (!msg) invalid()
    const reasoningPart = typeof msg.reasoning_content === 'string' ? msg.reasoning_content : ''
    if (reasoningPart.trim()) reasoned = true
    if (reasoningPart) {
      const room = REASONING_LIMIT - reasoning.length
      if (room > 0) reasoning += reasoningPart.slice(0, room)
      if (reasoningPart.length > room) truncated = true
    }
    text += msg.content ?? ''
    if (text.length > 64_000) invalid()
    msg.tool_calls?.forEach((part, position) => {
      const index = part.index ?? (streaming ? invalid() : position)
      const call = calls.get(index) ?? { id: '', name: '', arguments: '' }
      if (part.id && call.id) invalid()
      call.id += part.id ?? ''
      call.name += part.function.name ?? ''
      call.arguments += part.function.arguments ?? ''
      if (Buffer.byteLength(call.arguments) > 32768) invalid()
      calls.set(index, call)
    })
    finish = chunk.finish_reason ?? undefined
  }
  if (!streaming) accept(await json(response))
  else {
    let done = false
    for await (const frame of frames(response)) {
      const data = frame
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n')
      if (!data) continue
      if (data === '[DONE]') {
        done = true
        break
      }
      accept(JSON.parse(data))
    }
    if (!done) invalid()
  }
  if (!finish || (finish === 'tool_calls') !== !!calls.size || (!calls.size && !text.trim())) invalid()
  const ordered = Array.from({ length: calls.size }, (_, index) => {
    const call = calls.get(index)
    if (!call || !/^[\w-]{1,128}$/.test(call.id) || !/^[\w-]{1,64}$/.test(call.name)) invalid()
    return call
  })
  if (new Set(ordered.map((x) => x.id)).size !== ordered.length) invalid()
  if (truncated) reasoning = reasoning.slice(0, REASONING_LIMIT - REASONING_TRUNCATED.length) + REASONING_TRUNCATED
  if (key && (text.includes(key) || reasoning.includes(key) || ordered.some((c) => Object.values(c).some((v) => v.includes(key)))))
    invalid()
  return {
    text,
    calls: ordered,
    usage,
    ...(reasoned ? { reasoned: true } : {}),
    ...(reasoning.trim() ? { reasoning } : {}),
  }
}
