import { expect, test, onTestFinished, vi } from 'vitest'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { prepareRequest } from '@faber/adapters/models'
import { createModel, modelLimits } from '@faber/runtime/domain'
import type { Prompt } from '@faber/kernel'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createDesktopHost } from '@desktop/runtime/bootstrap/execution'
import { agentExecutor } from '@desktop/runtime/bootstrap/agent'
import { PrivateClient } from '@desktop/runtime/gateway/private'
import { createClient, isActive, type Entry } from '@faber/sdk'
import { identify } from '@builtin/tools/workspace/read-text'
import { selectRoot } from '@builtin/tools/workspace/tree'
import { protocolCommand } from '@faber/protocol'
import type { Challenge } from '@faber/actions'

const id = () => crypto.randomUUID()

function setup(contextWindow = 65536) {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-test-'))
  const path = join(dir, 'project')
  mkdirSync(path)
  writeFileSync(join(path, 'main.ts'), 'const value="private-snippet"')
  const db = join(dir, 'history.sqlite'),
    key = randomBytes(32)
  const model = { ...createModel('test'), contextWindow }
  const modelId = id(),
    projectId = id(),
    connectionId = id()
  const calls: [string, unknown, string?][] = []
  let allow = (_c: Challenge) => true
  const sent: string[] = []
  const chats: Prompt[] = []
  let prepared = ''
  let tools = true
  const selected: { path: string; selectionId: string; identity: string; alias: string }[] = []
  const bridge = new PrivateClient((request) => {
    let value: unknown
    switch (request.method) {
      case 'resolveSources':
        value = selected.filter((f) => request.input.ids.includes(f.selectionId))
        break
      case 'approve':
        value = { ...request.input, choice: allow(request.input) ? 'once' : 'deny' }
        break
      case 'prepare':
        prepared = JSON.stringify(request.input.input)
        value = {
          handle: 'h',
          digest: 'digest',
          url: 'https://example.test',
          model: 'test',
          outputTokens: 1024,
          estimate: 1000,
        }
        break
      case 'generate': {
        sent.push(prepared)
        const c = calls.shift()
        value = {
          usage: 200,
          text: c ? (c[2] ?? '') : '完成',
          calls: c ? [{ id: id(), name: c[0], arguments: JSON.stringify(c[1]) }] : [],
        }
        break
      }
      default:
        throw Error('unexpected')
    }
    queueMicrotask(() => bridge.receive({ id: request.id, value }))
  })
  function init() {
    const store = new SqliteRunStore(db)
    store.work.unlock(key)
    const host = createDesktopHost(
      store,
      {
        async *generate(prompt) {
          chats.push(prompt)
          yield '聊天回复'
        },
      },
      () => ({
        tools,
        ref: { id: modelId, connectionId, name: 'test', revision: 1 },
        ...modelLimits(model),
        projectOutputTokens: modelLimits(model, true).outputTokens,
      }),
      agentExecutor(bridge, store.work),
    )
    const client = createClient({
      request: async (cmd) => host.request(protocolCommand.parse(cmd)),
      pickWorkspace: async (projectId) =>
        host.request({ type: 'bindDirectory', projectId, root: await selectRoot(path) }),
    })
    return { store, host, client }
  }
  let state = init()
  onTestFinished(() => {
    state.store.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  async function bind() {
    const b = (await state.client.pickWorkspace(projectId))!.binding!
    return b
  }
  async function finish(entry: Entry) {
    const runId = entry.run.runId
    await expect
      .poll(() => isActive(state.store.find(runId)!.run.status), { interval: 10, timeout: 5000 })
      .toBe(false)
    return state.store.find(runId)!.run
  }
  return {
    path,
    db,
    bind,
    finish,
    calls,
    sent,
    chats,
    selected,
    projectId,
    get client() {
      return state.client
    },
    get store() {
      return state.store
    },
    restart() {
      state.store.close()
      state = init()
    },
    setTools(enabled: boolean) {
      tools = enabled
    },
    deny(fn: typeof allow) {
      allow = (c) => !fn(c)
    },
  }
}
const edit = ['editFiles', { edits: [{ path: 'main.ts', before: 'value', after: 'name' }] }] as [
  string,
  unknown,
]

test('工作事件可按游标回看文件、搜索、行号和修改规模，不携带源码、补丁或原始参数', async () => {
  const f = setup()
  await f.bind()
  const options = { initialProjectId: f.projectId }
  f.calls.push(
    ['list', {}],
    ['search', { query: 'value' }],
    ['search', { query: 'password=never-publish' }],
    ['read', { path: 'main.ts' }],
    edit,
  )
  const entry = await f.client.start('查看并修改', id(), id(), options)
  const run = await f.finish(entry)
  expect(run.status).toBe('completed')
  const events = await f.client.events(run.runId, 0)
  const actions = events.flatMap((e) => (e.activity ? [e.activity] : []))
  expect(actions).toMatchObject([
    { kind: 'list', count: 1 },
    { kind: 'search', target: 'value', count: 1, matches: [{ path: 'main.ts', line: 1 }] },
    { kind: 'search', target: '', count: 0 },
    { kind: 'read', path: 'main.ts', start: 1, end: 1 },
    { kind: 'change', files: [{ path: 'main.ts', lines: { added: 1, removed: 1 } }] },
  ])
  expect(JSON.stringify(events)).not.toMatch(/private-snippet|never-publish|beforeHash|afterHash/)
  f.restart()
  const cursor = events.find((e) => e.activity?.kind === 'read')!.sequence
  expect(await f.client.events(run.runId, cursor)).toEqual(events.filter((e) => e.sequence > cursor))
  expect(readFileSync(f.db!).includes(Buffer.from('private-snippet'))).toBe(false)
})

test('中间回复和工具快照按步骤回放，重启后不受磁盘修改影响', async () => {
  const f = setup()
  await f.bind()
  const options = { initialProjectId: f.projectId }
  const update = '第一轮：查看项目目录。\n\n' + '目录说明'.repeat(50)
  for (let i = 0; i < 45; i++) writeFileSync(join(f.path, `file-${i}.ts`), '')
  f.calls.push(
    ['list', {}, update],
    ['list', { offset: 40 }],
    ['read', { path: 'main.ts' }, '第二轮：读取 `main.ts`。'],
    edit,
    ['read', { path: 'main.ts' }],
  )
  const entry = await f.client.start('读取并修改', id(), id(), options)
  const run = await f.finish(entry)
  expect(run.status).toBe('completed')
  writeFileSync(join(f.path, 'main.ts'), 'new disk contents')
  f.restart()
  const events = await f.client.events(run.runId)
  expect(events.flatMap((e) => e.modelOutput?.text ?? [])).toEqual([update, '第二轮：读取 `main.ts`。'])
  expect(JSON.stringify(events)).not.toContain('private-snippet')
  expect(readFileSync(f.db!).includes(Buffer.from(update.slice(0, 10)))).toBe(false)
  const results = await Promise.all(
    events
      .filter((e) => e.activity?.kind === 'list' || e.activity?.kind === 'read')
      .map((e) => f.client.readStepResult(run.runId, e.sequence)),
  )
  expect(results[0]).toMatchObject({ kind: 'list', count: 40, more: true, offset: 0 })
  expect(results[0]?.kind === 'list' && results[0].paths).toHaveLength(40)
  expect(results[1]).toMatchObject({
    kind: 'list',
    count: 6,
    offset: 40,
    paths: expect.arrayContaining(['main.ts']),
  })
  expect(results[2]).toEqual({ kind: 'read', start: 1, text: 'const value="private-snippet"' })
  expect(results[3]).toEqual({ kind: 'read', start: 1, text: 'const name="private-snippet"' })
  expect(
    await f.client.readStepResult(run.runId, events.find((e) => e.activity?.kind === 'change')!.sequence),
  ).toMatchObject({ kind: 'change', files: [{ path: 'main.ts' }] })
  await f.client.workspace({ type: 'deleteChat', id: entry.task.sessionId })
  await expect(
    f.client.readStepResult(run.runId, events.find((e) => e.activity?.kind === 'read')!.sequence),
  ).rejects.toThrow()
})

test('新会话默认权限和文本回复共用执行器，重绑后隔离历史', async () => {
  const f = setup()
  const chat = await f.finish(await f.client.start('普通问题', id()))
  expect(chat.agent?.permission).toBe('read')
  expect(chat.text).toBe('聊天回复')
  const session = id()
  await f.bind()
  const first = await f.finish(
    await f.client.start('项目内的第一条', session, id(), { initialProjectId: f.projectId }),
  )
  expect(first.agent?.permission).toBe('project')
  await f.finish(await f.client.start('继续', session))
  expect(f.sent.at(-1)).toContain('项目内的第一条')
  await f.finish(await f.client.start('单轮', session, id(), { single: true }))
  expect(f.sent.at(-1)).not.toContain('项目内的第一条')
  const folder = join(f.path, 'other')
  mkdirSync(folder)
  f.store.work.bind(f.projectId, await selectRoot(folder))
  await f.finish(await f.client.start('另一目录', session))
  expect(f.sent.at(-1)).not.toContain('项目内的第一条')
  f.setTools(false)
  const text = await f.finish(await f.client.start('纯文本', session))
  expect(text.text).toBe('聊天回复')
  expect(text.agent?.outcome).toBe('partial')
})

test('目录绑定跨重启保留，更换和解除目录立即使旧任务失效', async () => {
  const f = setup()
  const first = await f.bind()
  f.restart()
  expect(await f.client.binding(f.projectId)).toMatchObject({
    bindingId: first.bindingId,
    root: f.path,
    generation: first.generation,
  })
  expect(f.store.work.root(first).path).toBe(f.path)
  expect((await f.bind()).bindingId).toBe(first.bindingId)
  const nested = join(f.path, 'other')
  mkdirSync(nested)
  const second = f.store.work.bind(f.projectId, await selectRoot(nested))
  expect(second.generation).toBe(first.generation + 1)
  expect(() => f.store.work.root(first)).toThrow()
  await f.client.unbindWorkspace(second.bindingId, second.generation)
  f.restart()
  expect(await f.client.binding(f.projectId)).toBeUndefined()
  const unbound = await f.finish(
    await f.client.start('普通问题', id(), id(), { initialProjectId: f.projectId }),
  )
  expect(unbound.agent?.spec.binding).toBeUndefined()
  expect(f.chats).toHaveLength(1)
})

test('首轮请求只发送项目目录路径，不预读文件内容，模型按需读取后才进入请求', async () => {
  const f = setup()
  mkdirSync(join(f.path, '.git'))
  writeFileSync(join(f.path, '.git', 'HEAD'), 'ref: refs/heads/old\n')
  writeFileSync(join(f.path, 'README.md'), '# Atlas\nA map editor\n' + 'long '.repeat(20000))
  writeFileSync(join(f.path, 'package.json'), '{"name":"atlas-demo","scripts":{"dev":"vite"}}')
  writeFileSync(join(f.path, '.hidden'), 'NEVER_SEND')
  writeFileSync(join(f.path, '.gitignore'), 'README.private.md\n')
  writeFileSync(join(f.path, 'README.private.md'), 'IGNORE_ME')
  mkdirSync(join(f.path, 'src'))
  await f.bind()
  f.restart()
  await f.client.workspace({ type: 'saveProject', project: { id: f.projectId, name: '地图库', pinned: false } })
  writeFileSync(join(f.path, '.git', 'HEAD'), 'ref: refs/heads/feature/maps\n')
  const session = id()
  const first = await f.finish(
    await f.client.start('项目介绍', session, id(), { initialProjectId: f.projectId }),
  )
  expect(first.agent).toMatchObject({ tools: 0, outcome: 'complete', spec: { binding: expect.any(Object) } })
  expect(f.chats).toHaveLength(0)
  const msg = JSON.parse(f.sent[0]!).messages
  expect(msg[0].content).not.toContain('Atlas')
  const body = msg.at(-1).content
  expect(body).toContain(f.path)
  expect(body).toContain('项目介绍')
  expect(body).not.toContain('Atlas')
  expect(body).not.toContain('atlas-demo')
  expect(body).not.toContain('feature/maps')
  expect(body).not.toMatch(/NEVER_SEND|IGNORE_ME|README\.private|\.hidden/)
  expect(Buffer.byteLength(body)).toBeLessThan(2000)
  expect(
    (await f.client.events(first.runId)).flatMap((e) => (e.activity ? [e.activity.kind] : [])),
  ).toEqual([])
  expect(readFileSync(f.db!).includes(Buffer.from('A map editor'))).toBe(false)

  f.calls.push(['read', { path: 'README.md' }])
  const second = await f.finish(await f.client.start('读一下说明', session))
  expect(second.agent?.outcome).toBe('complete')
  expect(f.sent[1]).not.toContain('A map editor')
  expect(f.sent[2]).toContain('A map editor')
  expect(f.sent[2]).not.toMatch(/NEVER_SEND|IGNORE_ME/)
  expect(
    (await f.client.events(second.runId)).flatMap((e) =>
      e.activity?.kind === 'read' ? [e.activity.path] : [],
    ),
  ).toEqual(['README.md'])
  expect(readFileSync(f.db!).includes(Buffer.from('A map editor'))).toBe(false)
})

test('默认 8K 窗口首轮不预读大文件也能容纳全部工具，手动输出上限保持不变', async () => {
  const model = createModel('glm-5.3-flash')
  const f = setup(modelLimits(model).contextWindow)
  writeFileSync(join(f.path, 'README.md'), 'Sample project description'.repeat(1500))
  writeFileSync(join(f.path, 'package.json'), '{"name":"small-window"}')
  await f.bind()
  const run = await f.finish(await f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId }))
  expect(run.agent?.outcome).toBe('complete')
  const config = {
    id: id(),
    name: 'test',
    protocol: 'chat' as const,
    providerId: 'custom' as const,
    enabled: true,
    baseUrl: 'https://example.test',
  }
  const input = JSON.parse(f.sent[0]!)
  expect(input.tools).toHaveLength(6)
  const request = prepareRequest(config, model, input)
  const prepared = JSON.parse(request.body)
  expect(prepared.messages.at(-1).content).toContain(f.path)
  expect(request.body).not.toContain('Sample project')
  expect(request.body).not.toContain('small-window')
  expect(JSON.parse(request.body).max_tokens).toBe(modelLimits(model, true).outputTokens)
  model.parameters.maxOutputTokens = 1000
  expect(JSON.parse(prepareRequest(config, model, input).body).max_tokens).toBe(1000)
})

test('不预读项目文件，模型可直接回答或按需读取，忽略文件仍不可读', async () => {
  const f = setup()
  await f.bind()
  const start = () => f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId })
  const direct = await f.finish(await start())
  expect(direct.agent?.outcome).toBe('complete')
  expect(direct.text).toBe('完成')
  expect(f.sent[0]).not.toContain('private-snippet')
  writeFileSync(join(f.path, '.gitignore'), 'main.ts\n')
  f.calls.push(['read', { path: 'main.ts' }])
  const ignored = await f.finish(await start())
  expect(ignored.agent?.outcome).toBe('partial')
  expect(ignored.text).not.toContain('证据不足')
  expect(f.sent.at(-1)).not.toContain('private-snippet')
  expect(f.sent.at(-1)).toContain('SKIPPED')
  writeFileSync(join(f.path, '.gitignore'), 'other.txt\n')
  f.calls.push(['read', { path: 'main.ts' }])
  const read = await f.finish(await start())
  expect(read.agent?.outcome).toBe('complete')
  expect(f.sent.at(-2)).not.toContain('private-snippet')
  expect(f.sent.at(-1)).toContain('private-snippet')
})

test('项目目录丢失或同名替换时明确失败，不把新目录或普通聊天发给模型', async () => {
  const f = setup()
  await f.bind()
  f.restart()
  renameSync(f.path, f.path + '-old')
  for (const replaced of [false, true]) {
    if (replaced) {
      mkdirSync(f.path)
      writeFileSync(join(f.path, 'README.md'), 'NEVER_SEND')
    }
    const run = await f.finish(
      await f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId }),
    )
    expect(run.status).toBe('failed')
    expect(run.text).toMatch(/项目目录/)
  }
  expect(f.sent).toHaveLength(0)
  expect(f.chats).toHaveLength(0)
})

test('W2 只读任务通过搜索定位 Faber 存储与回归测试，修改与检查工具不可见', async () => {
  const f = setup()
  for (const file of [
    'packages/adapters/storage/sqlite/repositories/workspace.ts',
    'tests/integration/runtime/workspace.test.ts',
  ]) {
    mkdirSync(join(f.path, file, '..'), { recursive: true })
    copyFileSync(file, join(f.path, file))
  }
  f.calls.push(
    ['search', { query: 'searchChats' }],
    ['search', { query: 'client.search' }],
    ['read', { path: 'packages/adapters/storage/sqlite/repositories/workspace.ts', start: 40, count: 15 }],
    edit,
  )
  await f.bind()
  const opts = {
    initialProjectId: f.projectId,
    initialPreferences: { model: 'default', contextEnabled: true, permission: 'read' as const },
  }
  const entry = await f.client.start('分析项目名称搜索需要修改的代码和测试', id(), id(), opts)
  expect((await f.finish(entry)).status).toBe('completed')
  expect(f.sent.at(-1)).toContain('searchChats')
  expect(f.sent[2]).toContain('tests/integration/runtime/workspace.test.ts')
  expect(JSON.parse(f.sent[0]!).tools.map((t: { function: { name: string } }) => t.function.name)).toEqual([
    'read',
    'list',
    'search',
  ])
  expect(f.sent.at(-1)).toContain('SKIPPED')
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('const value')
})
test('会话自动使用项目工具，仅可查看时不提供写入或检查，读文件和多轮模型调用不审批', async () => {
  const f = setup()
  const session = id()
  await f.bind()
  const approvals = vi.fn(() => true)
  f.deny(approvals)
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const options = {
    initialProjectId: f.projectId,
    initialPreferences: { model: 'default', contextEnabled: true, permission: 'read' as const },
  }
  const request = id()
  const entry = await f.client.start('判断变量含义', session, request, options)
  expect((await f.client.start('判断变量含义', session, request, options)).run.runId).toBe(entry.run.runId)
  expect((await f.finish(entry)).status).toBe('completed')
  expect(f.sent).toHaveLength(3)
  expect(f.sent[0]).not.toContain('private-snippet')
  expect(f.sent[1]).toContain('private-snippet')
  for (const request of f.sent)
    expect(JSON.stringify(JSON.parse(request).tools)).not.toMatch(/editFiles|runCheck/)
  expect(f.sent[2]).toContain('SKIPPED')
  expect(approvals).not.toHaveBeenCalled()
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('value')
  const follow = await f.client.start('普通问题', session)
  expect((await f.finish(follow)).agent?.permission).toBe('read')
  expect(approvals).not.toHaveBeenCalled()
})

test('关闭项目工具后项目请求明确失败，不会改走普通聊天', async () => {
  const f = setup()
  await f.bind()
  vi.stubEnv('FABER_WORKBENCH', '0')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  await expect(f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId })).rejects.toThrow(
    /已停用/,
  )
  expect(f.chats).toEqual([])
  const local = await f.client.start('/version', id(), id(), { initialProjectId: f.projectId })
  expect((await f.finish(local)).status).toBe('completed')
  expect(f.sent).toEqual([])
})

test('项目内自动写入、越界跳过、重复提交及重启后不重复执行', async () => {
  const f = setup()
  await f.bind()
  const session = id(),
    request = id(),
    opts = { initialProjectId: f.projectId }
  const outside = join(f.path, '..', 'outside.txt')
  writeFileSync(outside, 'safe')
  const approval = vi.fn(() => true)
  f.deny(approval)
  f.calls.push(
    ['writeFile', { path: outside, content: 'no' }],
    ['read', { path: 'main.ts' }],
    edit,
    ['read', { path: 'main.ts' }],
    ['editFiles', { edits: [{ path: 'main.ts', before: 'name', after: 'renamed' }] }],
  )
  const start = () => f.client.start('两次修改', session, request, opts)
  const run = await f.finish(await start())
  expect(run.status, run.text).toBe('completed')
  expect(run.agent).toMatchObject({ permission: 'project', hasEffects: true, outcome: 'partial' })
  expect(approval).not.toHaveBeenCalled()
  expect(readFileSync(outside, 'utf8')).toBe('safe')
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('renamed')
  f.restart()
  expect((await start()).run.runId).toBe(run.runId)
  await expect(f.client.start('别的请求', session, request, opts)).rejects.toThrow()
  await expect(f.client.retry(run.taskId)).rejects.toThrow()
  expect((await f.client.events(run.runId)).filter((e) => e.activity?.kind === 'change')).toHaveLength(2)
  await f.client.workspace({
    type: 'configureChat',
    id: session,
    preferences: { model: 'default', contextEnabled: true, permission: 'full' },
  })
  f.calls.push(['readFile', { path: outside }], ['writeFile', { path: outside, content: 'updated' }])
  const full = await f.finish(await f.client.start('修改项目外文件', session))
  expect(full.status, full.text).toBe('completed')
  expect(readFileSync(outside, 'utf8')).toBe('updated')
  f.restart()
  expect(f.store.chatState(session)?.preferences?.permission).toBe('full')
  expect(approval).not.toHaveBeenCalled()
})

test('派发登记后丢失确认，不重复写入', async () => {
  const f = setup()
  await f.bind()
  const update = f.store.update.bind(f.store)
  let lost = false
  vi.spyOn(f.store, 'update').mockImplementation((run, rev, record) => {
    update(run, rev, record)
    if (!lost && record?.action?.operation === 'write' && record.action.state === 'dispatchCommitted') {
      lost = true
      throw Error('lost acknowledgement')
    }
  })
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const run = await f.finish(await f.client.start('修改', id(), id(), { initialProjectId: f.projectId }))
  expect(lost).toBe(true)
  expect(run.agent?.outcome).toBe('unknown')
  f.restart()
  await expect(f.client.retry(run.taskId)).rejects.toThrow()
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('value')
})

test('执行摘要只列新增和修改的文件并去重', async () => {
  const f = setup()
  await f.bind()
  f.calls.push(
    ['read', { path: 'main.ts' }],
    edit,
    ['read', { path: 'main.ts' }],
    ['editFiles', { edits: [{ path: 'main.ts', before: 'name', after: 'label' }] }],
    ['editFiles', { edits: [{ path: 'new.ts', before: '', after: 'export const version = 1', create: true }] }],
  )
  const run = await f.finish(
    await f.client.start('修改文件', id(), id(), { initialProjectId: f.projectId }),
  )
  expect(run.status, run.text).toBe('completed')
  expect(run.text).toContain('- 修改 main.ts')
  expect(run.text).toContain('- 新增 new.ts')
  expect(run.text.match(/main\.ts/g)).toHaveLength(1)
  expect(run.text).not.toContain('退出码')
})

test('同轮使用项目和外部附件，跳过写附件仍执行独立的项目修改', async () => {
  const f = setup()
  await f.bind()
  const path = join(f.path, '..', '需求.txt')
  writeFileSync(path, '更新变量名')
  const selectionId = id()
  f.selected.push({ selectionId, path, identity: await identify(path), alias: 'A' })
  f.calls.push(
    ['workspace_readText', { source: 'A' }],
    ['workspace_applyPatch', { source: 'A', before: '更新', after: '完成' }],
    ['read', { path: 'main.ts' }],
    edit,
  )
  const run = await f.finish(
    await f.client.start('按附件改代码并更新附件', id(), id(), {
      initialProjectId: f.projectId,
      selectionIds: [selectionId],
    }),
  )
  expect(run.status, run.text).toBe('completed')
  expect(run.agent).toMatchObject({ outcome: 'partial', permission: 'project', hasEffects: true })
  expect(f.sent[0]).toContain('workspace_readText')
  expect(f.sent[0]).toContain('editFiles')
  expect(f.sent[1]).toContain('更新变量名')
  expect(f.sent.at(-1)).toContain('SKIPPED')
  expect(readFileSync(path, 'utf8')).toBe('更新变量名')
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('const name')
})

test('权限降低时立即停止旧运行，之后的请求使用新权限', async () => {
  const f = setup()
  await f.bind()
  const session = id()
  const entry = await f.client.start('执行前降低权限', session, id(), { initialProjectId: f.projectId })
  await f.client.workspace({
    type: 'configureChat',
    id: session,
    preferences: { model: 'default', contextEnabled: true, permission: 'read' },
  })
  expect((await f.finish(entry)).status).toBe('cancelled')
  const next = await f.finish(await f.client.start('请查看项目', session))
  expect(next.agent?.permission).toBe('read')
  expect(f.sent.at(-1)).not.toContain('runCommand')
})

test('系统密钥不可用时明确失败，不写入明文项目记录', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'key-failed-'))
  const store = new SqliteRunStore(join(dir, 'history.sqlite'))
  try {
    store.work.keyFailed()
    expect(() => store.work.requireKey()).toThrow('系统安全存储不可用')
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test.each(['project', 'full'] as const)(
  '小窗口混合请求允许在 %s 下同时读取附件及项目',
  async (permission) => {
    const f = setup(8192)
    await f.bind()
    const path = join(f.path, 'main.ts')
    const selectionId = id()
    f.selected.push({ selectionId, path, identity: await identify(path), alias: 'A' })
    f.calls.push(['workspace_readText', { source: 'A' }], ['read', { path: 'main.ts' }], edit)
    const run = await f.finish(
      await f.client.start('根据附件改代码', id(), id(), {
        initialProjectId: f.projectId,
        selectionIds: [selectionId],
        initialPreferences: { permission, model: 'default', contextEnabled: true },
      }),
    )
    expect(run.status, run.text).toBe('completed')
    expect(readFileSync(path, 'utf8')).toContain('const name')
    expect(f.sent.at(-1)).toContain('written')
    const config = {
      id: id(),
      name: 'test',
      protocol: 'chat' as const,
      providerId: 'custom' as const,
      enabled: true,
      baseUrl: 'https://example.test',
    }
    for (const body of f.sent)
      expect(
        prepareRequest(config, { ...createModel('glm-5.3-flash'), contextWindow: 8192 }, JSON.parse(body))
          .body,
      ).toContain('editFiles')
  },
)
