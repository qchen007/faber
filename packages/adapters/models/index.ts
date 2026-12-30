import {
  normalizeEndpoint,
  remoteId,
  type ConnectionFields,
  type ModelDefinition,
} from '@faber/runtime/domain'
import { generationRequest, headers, ProviderError, type ModelPrompt } from './providers/remote/request'
import { array, json, object, output } from './streaming'

export { generationRequest, ProviderError }

async function request(url: string, init: RequestInit) {
  const response = await fetch(url, { ...init, redirect: 'manual', credentials: 'omit' })
  if (response.ok) return response
  await response.body?.cancel().catch(() => {})
  const code = response.status
  if (code === 401 || code === 403) throw new ProviderError('认证失败，请检查 API Key 和模型访问权限。')
  if (code === 429) throw new ProviderError('服务限流或额度不足，请检查账户后重试。')
  if (code >= 300 && code < 400) throw new ProviderError('已阻止服务重定向，请填写最终地址。')
  if (code === 404 || code === 405)
    throw new ProviderError('接口不可用，请核对服务地址、协议与模型 ID。若不支持模型列表，可手动添加。')
  throw new ProviderError('服务返回 HTTP ' + code + '，请检查模型参数或稍后重试。')
}

export async function discover(connection: ConnectionFields, key?: string) {
  const ids = new Set<string>()
  const signal = AbortSignal.timeout(15_000)
  const protocol = connection.protocol
  let cursor = ''
  try {
    for (let page = 0; page < 20; page++) {
      const url = new URL(normalizeEndpoint(connection.baseUrl) + '/models')
      if (cursor) url.searchParams.set(protocol === 'gemini' ? 'pageToken' : 'after_id', cursor)
      const response = await request(url.href, { signal, headers: headers(protocol, key) })
      const data = object(await json(response))
      const rows = protocol === 'gemini' ? data.models : data.data
      if (!Array.isArray(rows)) throw new ProviderError('未识别的模型列表，请检查接口协议或手动添加。')
      for (const item of array(rows)) {
        if (
          protocol === 'gemini' &&
          Array.isArray(item.supportedGenerationMethods) &&
          !item.supportedGenerationMethods.includes('generateContent')
        )
          continue
        const raw = protocol === 'gemini' ? String(item.name ?? '').replace(/^models\//, '') : item.id
        const id = remoteId.safeParse(raw)
        if (id.success && !(key && id.data.includes(key))) ids.add(id.data)
        if (ids.size >= 2000) return [...ids]
      }
      const next =
        protocol === 'gemini' ? data.nextPageToken : protocol === 'anthropic' && data.has_more && data.last_id
      if (typeof next !== 'string' || !next || next === cursor) break
      cursor = next
    }
    return [...ids]
  } catch (cause) {
    if (cause instanceof ProviderError) throw cause
    throw new ProviderError(signal.aborted ? '获取模型列表超时。' : '连接失败，请检查地址和网络。')
  }
}

export async function* generate(
  connection: ConnectionFields,
  model: ModelDefinition,
  input: ModelPrompt,
  signal: AbortSignal,
  key?: string,
) {
  const { url, body, stream } = generationRequest(connection, model, input)
  try {
    const response = await request(url, {
      method: 'POST',
      signal,
      headers: headers(connection.protocol, key),
      body,
    })
    let total = 0
    let pending = ''
    for await (const part of output(response, connection.protocol, stream)) {
      signal.throwIfAborted()
      total += part.length
      if (total > 1_000_000) throw new ProviderError('输出过长，请降低输出上限。')
      // An untrusted endpoint may reflect an authorization header across multiple frames.
      pending += part
      let end = pending.length
      if (key) {
        if (pending.includes(key)) throw new ProviderError('服务响应包含访问凭据，已阻止显示和保存。')
        for (
          let i = pending.indexOf(key[0]!, Math.max(0, pending.length - key.length + 1));
          i >= 0;
          i = pending.indexOf(key[0]!, i + 1)
        ) {
          if (key.startsWith(pending.slice(i))) {
            end = i
            break
          }
        }
      }
      if (end) yield pending.slice(0, end)
      pending = pending.slice(end)
    }
    if (pending) yield pending
    if (!total) throw new ProviderError('服务未返回文本，请检查模型能力和输出上限。')
  } catch (cause) {
    signal.throwIfAborted()
    if (cause instanceof ProviderError) throw cause
    throw new ProviderError('模型连接失败或中断，请检查服务地址和网络。')
  }
}
import { aggregate } from './streaming/aggregate'
export { aggregate }
export { prepareRequest, type ChatInput } from './gateway/prepare'

export async function sendAgent(prepared: {url:string;body:string;stream:boolean},signal:AbortSignal,key?:string) {
  const response = await request(prepared.url,{method:'POST',headers:headers('chat',key),body:prepared.body,signal})
  return aggregate(response,prepared.stream,key)
}
