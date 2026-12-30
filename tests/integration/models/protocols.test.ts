import { afterEach, expect, test, vi } from 'vitest'
import { discover, generate, generationRequest } from '@faber/adapters/models'
import {
  createModel,
  normalizeEndpoint,
  parameterError,
  providers,
  type ConnectionFields,
  type ProviderId,
} from '@faber/runtime/domain'
import { externalLink, inferenceRequest, modelCommand, modelResponse, protocolCommand } from '@faber/protocol'

afterEach(() => vi.unstubAllGlobals())

function connection(providerId: ProviderId): ConnectionFields {
  const preset = providers[providerId]
  return {
    id: crypto.randomUUID(),
    name: 'Test',
    enabled: true,
    baseUrl: preset.urls[0] || 'http://localhost:9090/v1',
    providerId,
    protocol: preset.protocols[0],
  }
}

function splitSSE(rows: unknown[]) {
  const bytes = new TextEncoder().encode(
    ': hello\r\n\r\n' +
      rows
        .map((row) => 'data: ' + (typeof row === 'string' ? row : JSON.stringify(row)) + '\r\n\r\n')
        .join(''),
  )
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

const chat = {
  model: 'test',
  path: '/chat/completions',
  header: 'authorization',
  events: [
    { choices: [{ delta: { reasoning_content: 'private' } }] },
    { choices: [{ delta: { content: '好！' } }] },
    '[DONE]',
  ],
  json: { choices: [{ message: { content: '好！' } }] },
}
const cases = {
  openai: {
    model: 'gpt-5',
    path: '/responses',
    header: 'authorization',
    events: [
      { type: 'response.reasoning.delta', delta: 'private' },
      { type: 'response.output_text.delta', delta: '好！' },
      { type: 'response.completed' },
    ],
    json: { output: [{ content: [{ type: 'output_text', text: '好！' }] }] },
  },
  anthropic: {
    model: 'claude-sonnet-4-5',
    path: '/messages',
    header: 'x-api-key',
    events: [
      { delta: { type: 'thinking_delta', thinking: 'private' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: '好！' } },
      { type: 'message_stop' },
    ],
    json: {
      content: [
        { type: 'thinking', thinking: 'private' },
        { type: 'text', text: '好！' },
      ],
    },
  },
  google: {
    model: 'gemini-2.5-pro',
    path: '/models/gemini-2.5-pro:streamGenerateContent?alt=sse',
    header: 'x-goog-api-key',
    events: [
      {
        candidates: [
          {
            content: { parts: [{ thought: true, text: 'private' }, { text: '好！' }] },
            finishReason: 'STOP',
          },
        ],
      },
    ],
    json: { candidates: [{ content: { parts: [{ text: '好！' }] } }] },
  },
  deepseek: { ...chat, model: 'deepseek-chat' },
  zai: { ...chat, model: 'glm-4.5' },
  custom: chat,
}

test.each(['custom', 'openai', 'anthropic', 'google'] as const)('%s 只接收按序的对话正文', id => {
  const prompt = { input: '继续', history: [{ user: '问题', assistant: '回复', runId: 'private' }] }
  const { body } = generationRequest(connection(id), createModel('demo'), prompt)
  expect(body).not.toContain('private')
  const data = JSON.parse(body)
  if (id === 'google') {
    expect(data.contents).toEqual([
      { role: 'user', parts: [{ text: '问题' }] }, { role: 'model', parts: [{ text: '回复' }] },
      { role: 'user', parts: [{ text: '继续' }] },
    ])
  } else {
    expect(id === 'openai' ? data.input : data.messages).toEqual([
      { role: 'user', content: '问题' }, { role: 'assistant', content: '回复' }, { role: 'user', content: '继续' },
    ])
    if (id === 'openai') expect(data.store).toBe(false)
  }
})

test('窗口不能提供历史和角色，内部消息拒绝命令、伪造权限与超限材料', () => {
  const id = crypto.randomUUID()
  const history = [{ user: 'hi', assistant: 'ok' }]
  const data = { kind: 'generate', runId: id, sessionId: id, input: '继续', history,
    model: { id, connectionId: id, revision: 1, name: 'demo' } }
  expect(inferenceRequest.safeParse(data).success).toBe(true)
  expect(protocolCommand.safeParse({ type: 'start', sessionId: id, requestId: id, input: '继续', history }).success).toBe(false)
  for (const patch of [
    { approved: true }, { input: '/help' }, { history: [{ user: ' /version', assistant: 'hi' }] },
    { history: [{ ...history[0], role: 'system' }] }, { history: Array(65).fill(history[0]) },
    { history: [{ user: 'a', assistant: '好'.repeat(180000) }] },
  ]) expect(inferenceRequest.safeParse({ ...data, ...patch }).success).toBe(false)
  expect(externalLink.safeParse('https://example.com/page').success).toBe(true)
  for (const link of ['javascript:alert(1)', 'file:///tmp', 'data:text/html,x', 'https://user@host', '//example.com']) {
    expect(externalLink.safeParse(link).success).toBe(false)
  }
})

test.each(Object.keys(cases) as ProviderId[])('%s 连接鉴权、分片 UTF-8 及非流式结果', async (id) => {
  const c = connection(id)
  const example = cases[id]
  const model = createModel(example.model)
  const mock = vi
    .fn()
    .mockResolvedValueOnce(splitSSE(example.events))
    .mockResolvedValueOnce(Response.json(example.json))
  vi.stubGlobal('fetch', mock)
  for (const streaming of [true, false]) {
    model.parameters = { streaming }
    const chunks = []
    for await (const chunk of generate(c, model, 'hello', new AbortController().signal, 'test-key'))
      chunks.push(chunk)
    expect(chunks.join('')).toBe('好！')
  }
  const [url, init] = mock.mock.calls[0]!
  expect(url).toBe(c.baseUrl + example.path)
  expect(init.headers.get(example.header)).toBe(
    example.header === 'authorization' ? 'Bearer test-key' : 'test-key',
  )
  expect(init.redirect).toBe('manual')
  expect(init.body).toContain('hello')
  expect(init.body).not.toMatch(/test-key|temperature|top_p|topP|reasoning|thinking/)
  if (id === 'anthropic') expect(init.headers.get('anthropic-version')).toBe('2023-06-01')
  if (id === 'google') expect(mock.mock.calls[1]?.[0]).toMatch(/:generateContent$/)
})

test('各协议映射思考、输出和高级参数，拒绝互斥或越界设置', () => {
  const gpt = createModel('gpt-5')
  const c = connection('openai')
  gpt.parameters = { reasoningEffort: 'high', maxOutputTokens: 123 }
  expect(JSON.parse(generationRequest(c, gpt, 'hi').body)).toMatchObject({
    max_output_tokens: 123,
    reasoning: { effort: 'high' },
    store: false,
  })
  c.protocol = 'chat'
  expect(JSON.parse(generationRequest(c, gpt, 'hi').body)).toMatchObject({
    max_completion_tokens: 123,
    reasoning_effort: 'high',
  })
  gpt.parameters.temperature = 1
  expect(() => generationRequest(c, gpt, 'hi')).toThrow(/temperature/)
  const claude = createModel('claude-sonnet-4-5')
  claude.parameters = { thinkingMode: 'enabled', thinkingBudget: 1024, maxOutputTokens: 2048 }
  expect(JSON.parse(generationRequest(connection('anthropic'), claude, 'hi').body).thinking).toEqual({
    type: 'enabled',
    budget_tokens: 1024,
  })
  claude.parameters.thinkingBudget = 2048
  expect(parameterError(connection('anthropic'), claude)).toMatch(/预算/)
  const gemini = createModel('gemini-3-pro')
  gemini.parameters = { reasoningEffort: 'low', topK: 20 }
  expect(JSON.parse(generationRequest(connection('google'), gemini, 'hi').body).generationConfig).toEqual({
    thinkingConfig: { thinkingLevel: 'LOW' },
    maxOutputTokens: 4096,
    topK: 20,
  })
  const custom = createModel('local')
  custom.parameters = {
    stopSequences: ['end'],
    seed: 0,
    topP: 0.7,
    repetitionPenalty: 1.1,
    frequencyPenalty: -1,
    presencePenalty: 0,
    topK: 10,
  }
  expect(JSON.parse(generationRequest(connection('custom'), custom, 'hi').body)).toMatchObject({
    top_k: 10,
    top_p: 0.7,
    seed: 0,
    stop: ['end'],
    repetition_penalty: 1.1,
    frequency_penalty: -1,
    presence_penalty: 0,
  })
  for (const [id, name] of [
    ['deepseek', 'deepseek-reasoner'],
    ['zai', 'glm-5'],
  ] as const) {
    const model = createModel(name)
    model.parameters = { thinkingMode: 'enabled' }
    expect(JSON.parse(generationRequest(connection(id), model, 'hi').body).thinking.type).toBe('enabled')
  }
})

test('模型列表分页和去重，过滤非生成模型与无效 ID', async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        models: [
          { name: 'models/gemini-pro' },
          { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] },
        ],
        nextPageToken: 'next',
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        models: [{ name: 'models/gemini-pro' }, { name: 'models/gemini-flash' }, { name: '../bad' }],
      }),
    )
  vi.stubGlobal('fetch', mock)
  expect(await discover(connection('google'), 'key')).toEqual(['gemini-pro', 'gemini-flash'])
  expect(mock.mock.calls[1]?.[0]).toContain('pageToken=next')
})

test('错误脱敏、重定向阻止和中断流检测', async () => {
  const mock = vi.fn()
  vi.stubGlobal('fetch', mock)
  for (const [status, error] of [
    [302, /重定向/],
    [401, /认证失败/],
    [429, /限流/],
    [500, /HTTP 500/],
  ] as const) {
    mock.mockResolvedValueOnce(new Response('secret raw error', { status }))
    await expect(discover(connection('custom'))).rejects.toThrow(error)
  }
  mock.mockResolvedValueOnce(splitSSE([{ choices: [{ delta: { content: '部分' } }] }]))
  const stream = generate(connection('custom'), createModel('local'), 'ok', new AbortController().signal)
  expect((await stream.next()).value).toBe('部分')
  await expect(stream.next()).rejects.toThrow(/意外中断/)
})

test('跨帧回显的密钥不会出现在增量结果中', async () => {
  const parts = ['hello ', 'sk', '-123', '456']
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      splitSSE([...parts.map((content) => ({ choices: [{ delta: { content } }] })), '[DONE]']),
    ),
  )
  const stream = generate(
    connection('custom'),
    createModel('local'),
    'ok',
    new AbortController().signal,
    'sk-123456',
  )
  expect((await stream.next()).value).toBe('hello ')
  await expect(stream.next()).rejects.toThrow(/访问凭据/)
})

test('只接受安全地址与严格的模型消息，不允许读取凭据或提交批准标记', () => {
  for (const url of [
    'file:///tmp',
    'http://remote.test/v1',
    'https://user:pass@host',
    'https://host/?key=x',
    'https://host/#x',
  ]) {
    expect(() => normalizeEndpoint(url)).toThrow()
  }
  expect(normalizeEndpoint('http://[::1]:9000/v1/')).toBe('http://[::1]:9000/v1')
  expect(modelCommand.safeParse({ type: 'list', key: true }).success).toBe(false)
  expect(
    modelCommand.safeParse({
      type: 'saveConnection',
      connection: { ...connection('custom'), approved: true },
      revision: 0,
    }).success,
  ).toBe(false)
  expect(
    modelResponse.safeParse({
      kind: 'catalog',
      catalog: { connections: [], canEncrypt: true, defaultId: null },
      secret: 'key',
    }).success,
  ).toBe(false)
})
