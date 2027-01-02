import { test, expect, vi } from 'vitest'
import { aggregate, prepareRequest, sendAgent } from '@faber/adapters/models'
import { AgentRequests } from '@desktop/main/models/agent-request'
import { createModel } from '@faber/runtime/domain'

test('T11 核准内容按原字节发送，禁止重定向', async () => {
  const config = {
    id: crypto.randomUUID(),
    name: 'local',
    protocol: 'chat' as const,
    providerId: 'custom' as const,
    enabled: true,
    baseUrl: 'https://example.invalid',
  }
  const request = prepareRequest(config, createModel('gpt-4o', 'manual'), {
    messages: [{ role: 'user', content: 'A_ONLY' }],
    tools: [],
  })
  const fetch = vi.fn(async () => new Response('redirect', { status: 302 }))
  vi.stubGlobal('fetch', fetch)
  try {
    await expect(sendAgent(request, new AbortController().signal)).rejects.toThrow('重定向')
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      request.url,
      expect.objectContaining({ body: request.body, redirect: 'manual' }),
    )
    expect(request.body).not.toContain(config.id)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('T12 交错参数分片只在完整结束后返回', async () => {
  const frame = (delta: unknown, finish_reason?: string) =>
    'data: ' + JSON.stringify({ id: 'r', choices: [{ delta, finish_reason }] }) + '\n\n'
  const start = frame({
    tool_calls: [0, 1].map((index) => ({
      index,
      id: 'c' + index,
      function: { name: 'read', arguments: '{' },
    })),
  })
  const end = frame(
    { tool_calls: [1, 0].map((index) => ({ index, function: { arguments: '}' } })) },
    'tool_calls',
  )
  const done = 'data: [DONE]\n\n'
  const value = await aggregate(new Response(start + end + done), true)
  expect(value.calls.map((c) => [c.id, c.arguments])).toEqual([
    ['c0', '{}'],
    ['c1', '{}'],
  ])
  for (const s of [start, start + end, start + done, start.replace('c1', 'c0') + end + done])
    await expect(aggregate(new Response(s), true)).rejects.toThrow()
  const plain = frame({ content: '{"name":"read"}' }, 'stop') + done
  expect((await aggregate(new Response(plain), true)).calls).toEqual([])
  const thought = frame({ reasoning_content: 'PRIVATE' }) + frame({ reasoning_content: 'HIDDEN' })
  const reply = await aggregate(new Response(thought + frame({ content: '公开内容' }, 'stop') + done), true)
  expect(reply).toMatchObject({ text: '公开内容', reasoned: true, reasoning: 'PRIVATEHIDDEN' })
  const leaked = frame({ reasoning_content: '包含 sk-secret 的思考' }) + frame({ content: '公开内容' }, 'stop') + done
  await expect(aggregate(new Response(leaked), true, 'sk-secret')).rejects.toThrow()
})
test('T11 获取凭据期间连接版本变化时零发送，准备句柄不能再次使用', async () => {
  const model = createModel('gpt-4o', 'manual')
  const ref = { id: model.id, connectionId: crypto.randomUUID(), name: 'local', revision: 1 }
  const connection = {
    id: ref.connectionId,
    name: 'local',
    protocol: 'chat' as const,
    providerId: 'custom' as const,
    enabled: true,
    baseUrl: 'https://example.invalid',
    models: [model],
    revision: 1,
    sessionOnly: true,
  }
  let changed = false
  const service = new AgentRequests({
    resolve: () => {
      if (changed) throw Error('changed')
      return { model, connection }
    },
    key: async () => {
      changed = true
      return undefined
    },
  })
  const prepared = service.prepare('r', ref, { messages: [{ role: 'user', content: 'safe' }], tools: [] })
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  try {
    const send = () =>
      service.send('r', prepared.handle, prepared.digest, {
        callId: 'c',
        dispatchId: 'd',
        digest: 'x',
        expiresAt: Date.now() + 5000,
      })
    await expect(send()).rejects.toThrow('changed')
    await expect(send()).rejects.toThrow('失效')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})
