import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'
import { ModelsStore } from '@desktop/main/models/store'
import { ModelService } from '@desktop/main/models/service'
import { WorkerModels } from '@desktop/runtime/gateway/models'
import { createDesktopHost } from '@desktop/runtime/bootstrap/execution'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createModel, type ConnectionFields, type ModelCommand, type ModelDefinition } from '@faber/protocol'
import { createClient } from '@faber/sdk'

function setup(encrypted = true) {
  const dir = mkdtempSync(join(tmpdir(), 'faber-models-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const values = new Map<string, string>()
  const vault = {
    available: encrypted,
    save: async (_: string, key: string) => {
      const ref = crypto.randomUUID()
      values.set(ref, key)
      return ref
    },
    read: async (ref: string) => {
      const key = values.get(ref)
      if (!key) throw new Error()
      return key
    },
    remove: async (ref: string) => {
      values.delete(ref)
    },
  }
  const store = new ModelsStore(dir, vault)
  const fields: ConnectionFields = {
    id: crypto.randomUUID(),
    providerId: 'custom',
    baseUrl: 'https://local.example/v1',
    protocol: 'chat',
    name: 'Test',
    enabled: true,
  }
  async function apply(command: ModelCommand) {
    const result = await store.request(command)
    if (result.kind !== 'catalog') throw new Error(JSON.stringify(result))
    return result.catalog
  }
  const save = (model: ModelDefinition) =>
    apply({ type: 'saveModel', model, id: fields.id, revision: store.view().connections[0]!.revision })
  async function configure() {
    await apply({ type: 'saveConnection', connection: fields, revision: 0, key: 'test-secret' })
    const model = createModel('demo')
    await save(model)
    await apply({ type: 'setDefault', modelId: model.id })
    return model
  }
  return { dir, store, vault, fields, values, apply, configure, save }
}
afterEach(() => vi.unstubAllGlobals())

test('单条和历史消息直接发给当前模型，本地命令和无效历史不会外发', async () => {
  const { store, configure } = setup()
  await configure()
  const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content: 'done' } }] }))
  vi.stubGlobal('fetch', fetch)
  const service = new ModelService(store)
  const sessionId = crypto.randomUUID()
  const turns = [{ user: '原问题', assistant: '原回答' }]
  const send = (input: string, history = turns) => service.handle({
    kind: 'generate', runId: crypto.randomUUID(), sessionId, input, history, model: store.selection()!,
  }, vi.fn())
  await send('第一条', [])
  await send('继续')
  expect(fetch).toHaveBeenCalledTimes(2)
  await send(' /help')
  await send('继续', [{ user: '/version', assistant: 'version' }])
  await send('继续', [{ user: '原问题', assistant: ' ' }])
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('切换模型后使用新连接，带历史消息也无需确认', async () => {
  const { store, configure, fields, apply } = setup()
  await configure()
  const other = { ...fields, id: crypto.randomUUID(), name: '第二个连接', baseUrl: 'https://other.example/v1' }
  await apply({ type: 'saveConnection', connection: other, revision: 0, key: 'second-key' })
  const model = createModel('demo')
  await apply({ type: 'saveModel', id: other.id, model, revision: 1 })
  const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content: 'done' } }] }))
  vi.stubGlobal('fetch', fetch)
  const service = new ModelService(store)
  const sessionId = crypto.randomUUID()
  const send = () => service.handle({
    kind: 'generate', runId: crypto.randomUUID(), sessionId, input: '继续', estimatedTokens: 32,
    history: [{user:'a',assistant:'b'}], model: store.selection()!,
  }, vi.fn())
  await send()
  await apply({ type: 'setDefault', modelId: model.id })
  await send()
  await send()
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls[1]).toContain('https://other.example/v1/chat/completions')
  await apply({ type: 'setDefault', modelId: store.view().connections[0]!.models[0]!.id })
  await send()
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(fetch.mock.calls[3]).toContain('https://local.example/v1/chat/completions')
})

test('已保存凭据不回显，禁止跨地址复用，变更目标清空模型', async () => {
  const { store, dir, fields, values, apply, configure } = setup()
  await configure()
  expect(readFileSync(join(dir, 'models.json'), 'utf8')).not.toContain('test-secret')
  expect(JSON.stringify(store.view())).not.toMatch(/test-secret|ref|sessionOnly/)
  const altered = { ...fields, baseUrl: 'https://other.example/v1' }
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  for (const type of ['test', 'saveConnection'] as const) {
    expect((await store.request({ type, connection: altered, revision: 2 })).kind).toBe('error')
  }
  expect(fetch).not.toHaveBeenCalled()
  const next = await apply({ type: 'saveConnection', connection: altered, revision: 2, key: 'replacement' })
  expect([...values.values()]).toEqual(['replacement'])
  expect(next.defaultId).toBeNull()
  expect(next.connections[0]).toMatchObject({ models: [] })
})

test('安全存储不可用时必须显式选择临时凭据，重启后连接不可用', async () => {
  const { store, dir, fields, values, vault, apply, save } = setup(false)
  const command = { type: 'saveConnection', revision: 0, connection: fields, key: 'test-secret' } as const
  expect((await store.request(command)).kind).toBe('error')
  await apply({ ...command, sessionOnly: true })
  const model = createModel('test')
  await save(model)
  await apply({ type: 'setDefault', modelId: model.id })
  expect(store.selection()?.id).toBe(model.id)
  values.clear()
  const loaded = new ModelsStore(dir, vault)
  await loaded.load()
  expect(loaded.view().connections[0]?.credential).toBe('unavailable')
  expect(loaded.selection()).toBeUndefined()
})

test('发现模型时保留手动配置，并发修改拒绝旧版本，默认模型停用后不会转发', async () => {
  const { store, fields, apply, configure, save } = setup()
  const model = await configure()
  model.parameters = { temperature: 0.4 }
  await save(model)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data: [{ id: 'demo' }, { id: 'other' }, { id: 'other' }] })),
  )
  const result = await apply({ type: 'discover', id: fields.id, revision: 3 })
  expect(result.connections[0]?.models).toMatchObject([model, { modelId: 'other', enabled: false }])
  expect((await store.request({ type: 'deleteConnection', id: fields.id, revision: 1 })).kind).toBe('error')
  const selected = store.selection()!
  await save({ ...model, enabled: false })
  expect(store.selection()).toBeUndefined()
  expect(() => store.resolve(selected)).toThrow(/配置已变化/)
})

test('读取密钥期间取消或更换凭据，派发前重新检查，不发送输入', async () => {
  const { store, configure, fields, apply } = setup()
  await configure()
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  vi.spyOn(store, 'key').mockImplementation(async () => {
    await pending
    return 'test-secret'
  })
  const service = new ModelService(store)
  const reply = vi.fn()
  const model = store.selection()!
  const first = crypto.randomUUID()
  const prompt = { sessionId: crypto.randomUUID(), input: 'test', history: [] }
  const a = service.handle({ kind: 'generate', runId: first, model, ...prompt }, reply)
  service.clear(first)
  const b = service.handle({ kind: 'generate', runId: crypto.randomUUID(), model, ...prompt }, reply)
  await apply({ type: 'saveConnection', connection: fields, revision: 2, key: 'updated' })
  release()
  await Promise.all([a, b])
  expect(fetch).not.toHaveBeenCalled()
  expect(reply).toHaveBeenCalledOnce()
  expect(reply.mock.calls[0]?.[0].error).toMatch(/配置已变化/)
})

test('重复请求和终态写入故障只生成一次，重试仍绑定原始目标，历史可重新打开', async () => {
  const { store, configure, dir, save } = setup()
  const model = await configure()
  const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content: 'done' } }] }))
  vi.stubGlobal('fetch', fetch)
  const service = new ModelService(store)
  const proxy: WorkerModels = new WorkerModels(
    (cmd) => void service.handle(cmd, (value) => proxy.receive(value)),
  )
  proxy.receive(service.selection())
  const file = join(dir, 'history.sqlite')
  const db = new SqliteRunStore(file)
  const write = db.update.bind(db)
  let failed = false
  db.update = (run, initial) => {
    if (!failed && run.status === 'completed') {
      failed = true
      throw new Error('simulated storage issue')
    }
    write(run, initial)
  }
  const host = createDesktopHost(
    db,
    proxy.forRun.bind(proxy),
    proxy.resolve.bind(proxy),
  )
  const client = createClient({ request: async (cmd) => host.request(cmd) })
  const id = crypto.randomUUID(),
    key = crypto.randomUUID()
  const entry = await client.start('hello', id, key)
  const same = await client.start('hello', id, key)
  expect(same.run.runId).toBe(entry.run.runId)
  await vi.waitFor(() => expect(db.find(entry.run.runId)?.run.text).toBe('done'))
  expect(db.events(entry.run.runId, 0).map((event) => event.sequence)).toEqual([1, 2, 3])
  expect(fetch).toHaveBeenCalledOnce()
  await save({ ...model, parameters: { temperature: 0.7 } })
  proxy.receive(service.selection())
  const retry = await client.retry(entry.task.taskId)
  await vi.waitFor(() => expect(db.find(retry.run.runId)?.run.text).toMatch(/原模型/))
  expect(fetch).toHaveBeenCalledOnce()
  db.close()
  const reopened = new SqliteRunStore(file)
  try {
    expect(reopened.history().map((item) => item.run.model)).toEqual([entry.run.model, entry.run.model])
    reopened.workspace({ type: 'deleteChat', id })
    expect(reopened.history()).toEqual([])
  } finally {
    reopened.close()
  }
})
