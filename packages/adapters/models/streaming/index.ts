import type { ModelProtocol } from '@faber/runtime/domain'
import { ProviderError } from '../providers/remote/request'

type RecordValue = Record<string, unknown>
export function object(value: unknown): RecordValue {
  return typeof value === 'object' && value !== null ? (value as RecordValue) : {}
}
export function array(value: unknown): RecordValue[] {
  return Array.isArray(value) ? value.map(object) : []
}

function answer(protocol: ModelProtocol, data: unknown, streaming: boolean) {
  const event = object(data)
  if (
    event.error ||
    ['error', 'response.failed', 'response.incomplete'].includes(String(event.type)) ||
    ['failed', 'incomplete'].includes(String(event.status))
  ) {
    throw new ProviderError('服务商未能完成生成，请核对模型、输出上限或内容限制。')
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  if (protocol === 'responses') {
    if (streaming) return event.type === 'response.output_text.delta' ? text(event.delta) : ''
    return (
      text(event.output_text) ||
      array(event.output)
        .flatMap((item) => array(item.content))
        .filter((block) => block.type === 'output_text')
        .map((block) => text(block.text))
        .join('')
    )
  }
  if (protocol === 'anthropic') {
    const delta = object(event.delta)
    if (streaming) return delta.type === 'text_delta' ? text(delta.text) : ''
    return array(event.content)
      .filter((block) => block.type === 'text')
      .map((block) => text(block.text))
      .join('')
  }
  if (protocol === 'gemini') {
    return array(object(array(event.candidates)[0]?.content).parts)
      .filter((part) => !part.thought)
      .map((part) => text(part.text))
      .join('')
  }
  const choice = array(event.choices)[0]
  return text(object(streaming ? choice?.delta : choice?.message).content)
}

async function* decoded(response: Response) {
  if (!response.body) throw new ProviderError('服务商返回了空响应。')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > 16 * 1024 * 1024) throw new ProviderError('响应过大，请降低输出上限。')
      yield decoder.decode(value, { stream: true })
    }
    yield decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function parse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    throw new ProviderError('服务响应格式异常，请检查协议和服务地址。')
  }
}

export async function json(response: Response) {
  let raw = ''
  for await (const text of decoded(response)) raw += text
  return parse(raw)
}

export async function* frames(response: Response) {
  let buffer = ''
  for await (const text of decoded(response)) {
    buffer += text
    let boundary = /\r?\n\r?\n/.exec(buffer)
    while (boundary) {
      yield buffer.slice(0, boundary.index)
      buffer = buffer.slice(boundary.index + boundary[0].length)
      boundary = /\r?\n\r?\n/.exec(buffer)
    }
  }
  if (buffer) yield buffer
}

export async function* output(response: Response, protocol: ModelProtocol, stream: boolean) {
  if (!stream || response.headers.get('content-type')?.includes('application/json')) {
    const result = answer(protocol, await json(response), false)
    if (result) yield result
    return
  }
  let done = false
  for await (const frame of frames(response)) {
    const raw = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
      .trim()
    if (!raw) continue
    if (raw === '[DONE]') return
    const data = object(parse(raw))
    const part = answer(protocol, data, true)
    if (part) yield part
    if (data.type === 'response.completed' || data.type === 'message_stop') return
    if (array(data.candidates)[0]?.finishReason || array(data.choices)[0]?.finish_reason) done = true
  }
  if (!done) throw new ProviderError('模型输出流意外中断，未收到结束标记。')
}
