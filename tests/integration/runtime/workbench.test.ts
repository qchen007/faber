import { expect, test, onTestFinished, vi } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { prepareRequest } from '@faber/adapters/models'
import { createModel, modelLimits } from '@faber/runtime/domain'
import type { Prompt } from '@faber/kernel'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createDesktopHost } from '@desktop/runtime/bootstrap/execution'
import { agentExecutor } from '@desktop/runtime/bootstrap/agent'
import { PrivateClient } from '@desktop/runtime/gateway/private'
import { createClient, isActive, type Entry, type CodingOptions } from '@faber/sdk'
import { selectRoot } from '@builtin/tools/workspace/tree'
import { protocolCommand } from '@faber/protocol'
import type { Challenge } from '@faber/actions'

const id = () => crypto.randomUUID()

function setup(persistent = true, contextWindow = 65536) {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-test-'))
  const path = join(dir, 'project')
  mkdirSync(path)
  writeFileSync(join(path, 'main.ts'), 'const value="private-snippet"')
  const db = persistent ? join(dir, 'history.sqlite') : undefined,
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
  const bridge = new PrivateClient((request) => {
    let value: unknown
    switch (request.method) {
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
          text: c ? c[2] ?? '' : '完成',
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
    return {
      mode: 'coding' as const,
      intent: 'edit' as const,
      modelId,
      bindingId: b.bindingId,
      generation: b.generation,
      acceptance: '',
    }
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
const edit = ['proposeEdits', { edits: [{ path: 'main.ts', before: 'value', after: 'name' }] }] as [
  string,
  unknown,
]

test('工作事件可按游标回看文件、搜索、行号和修改规模，不携带源码、补丁或原始参数', async () => {
  const f = setup()
  const options = await f.bind()
  f.calls.push(
    ['list', {}],
    ['search', {query: 'value'}],
    ['search', {query: 'password=never-publish'}],
    ['read', {path: 'main.ts'}],
    edit,
    ['inspectDiff', {}],
  )
  const entry = await f.client.start('查看并修改', id(), id(), options)
  const run = await f.finish(entry)
  expect(run.status).toBe('completed')
  const events = await f.client.events(run.runId, 0)
  const actions = events.flatMap(e=>e.activity ? [e.activity] : [])
  expect(actions).toMatchObject([
    {kind:'list',count:1},
    {kind:'search',target:'value',count:1,matches:[{path:'main.ts',line:1}]},
    {kind:'search',target:'',count:0},
    {kind:'read',path:'main.ts',start:1,end:1},
    {kind:'change',files:[{path:'main.ts',lines:{added:1,removed:1}}]},
    {kind:'diff',count:1},
  ])
  expect(JSON.stringify(events)).not.toMatch(/private-snippet|never-publish|beforeHash|afterHash/)
  f.restart()
  const cursor=events.find(e=>e.activity?.kind==='read')!.sequence
  expect(await f.client.events(run.runId,cursor)).toEqual(events.filter(e=>e.sequence>cursor))
  expect(readFileSync(f.db!).includes(Buffer.from('private-snippet'))).toBe(false)
})

test('中间回复和工具快照按步骤回放，重启后不受磁盘修改影响', async () => {
  const f = setup()
  const options = await f.bind()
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
  expect(events.flatMap(e => e.modelOutput?.text ?? [])).toEqual([update, '第二轮：读取 `main.ts`。'])
  expect(JSON.stringify(events)).not.toContain('private-snippet')
  expect(readFileSync(f.db!).includes(Buffer.from(update.slice(0, 10)))).toBe(false)
  const results = await Promise.all(events
    .filter(e => e.activity?.kind === 'list' || e.activity?.kind === 'read')
    .map(e => f.client.readStepResult(run.runId, e.sequence)))
  expect(results[0]).toMatchObject({ kind: 'list', count: 40, more: true, offset: 0 })
  expect(results[0]?.kind === 'list' && results[0].paths).toHaveLength(40)
  expect(results[1]).toMatchObject({ kind: 'list', count: 6, offset: 40, paths: expect.arrayContaining(['main.ts']) })
  expect(results[2]).toEqual({ kind: 'read', start: 1, text: 'const value="private-snippet"' })
  expect(results[3]).toEqual({ kind: 'read', start: 1, text: 'const name="private-snippet"' })
  await expect(f.client.readStepResult(run.runId, events.find(e => e.activity?.kind === 'change')!.sequence)).rejects.toThrow()
  await f.client.workspace({ type: 'deleteChat', id: entry.task.sessionId })
  await expect(f.client.readStepResult(run.runId, events.find(e => e.activity?.kind === 'read')!.sequence)).rejects.toThrow()
})

test('普通聊天、编程、追问共享会话，仅带可见问答，尊重单次跳过、关闭与重置', async () => {
  const f = setup()
  const session = id()
  const opts = { ...(await f.bind()), intent: 'auto' as const }
  f.setTools(false)
  const first = await f.client.start('先讨论方案', session)
  await f.finish(first)
  await f.client.workspace({ type: 'updateChat', id: session, projectId: f.projectId })
  await expect(f.client.retry(first.task.taskId)).rejects.toThrow(/重新发送/)
  await expect(f.client.start('项目介绍', session)).rejects.toThrow(/支持工具/)
  expect(f.chats).toHaveLength(1)
  f.setTools(true)
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const second = await f.client.start('按前面的方案修改', session, id(), opts)
  await f.finish(second)
  expect(JSON.parse(f.sent[0]!).messages.slice(1, 3)).toEqual([
    { role: 'user', content: '先讨论方案' },
    { role: 'assistant', content: '聊天回复' },
  ])
  const taskId = second.task.taskId
  const changeId = (await f.client.readTask(taskId)).detail.versions.at(-1)!.changeId
  const cmd = {
    type: 'continueTask' as const,
    taskId,
    changeId,
    fromRunId: second.run.runId,
    requestId: id(),
    feedback: '请确认边界情况',
    modelId: opts.modelId,
  }
  const follow = await f.client.runWork(cmd)
  await f.finish(follow)
  expect((await f.client.runWork(cmd)).run.runId).toBe(follow.run.runId)
  expect(f.sent.at(-1)).not.toContain('private-snippet')
  expect(f.sent.at(-1)).toContain('请确认边界情况')
  expect(await f.client.search('边界情况')).toEqual([session])
  const plain = await f.client.start('再解释一下', session)
  await f.finish(plain)
  expect(plain.run.context?.codingHistory).toBe(true)
  expect(JSON.parse(f.sent.at(-1)!).messages.slice(1, 7).map((m: { content: string }) => m.content))
    .toEqual(['先讨论方案', '聊天回复', '按前面的方案修改', '完成', '请确认边界情况', '完成'])
  expect((await f.client.workspace()).chats).toMatchObject([
    { id: session, title: '先讨论方案', projectId: f.projectId },
  ])
  f.setTools(true)
  const noRead = vi.fn((c: Challenge) => c.title.includes('读取仓库'))
  f.deny(noRead)
  const single = await f.client.start('独立问题', session, id(), { ...opts, single: true })
  expect((await f.finish(single)).status).toBe('completed')
  expect(single.run.context?.sourceRunIds).toEqual([])
  expect(noRead.mock.results.every((r) => !r.value)).toBe(true)
  const configure = (contextEnabled: boolean) =>
    f.client.workspace({
      type: 'configureChat',
      id: session,
      preferences: { model: opts.modelId, contextEnabled },
    })
  await configure(false)
  await f.finish(await f.client.start('关闭历史', session, id(), opts))
  expect(JSON.parse(f.sent.at(-1)!).messages).toHaveLength(2)
  await configure(true)
  await f.client.workspace({ type: 'resetContext', id: session })
  await f.finish(await f.client.start('重新开始', session, id(), opts))
  expect(JSON.parse(f.sent.at(-1)!).messages).toHaveLength(2)
  expect(await f.client.conversation(session)).toHaveLength(7)
  f.deny(() => false)
  await f.client.workspace({ type: 'resetContext', id: session })
  const resumed = await f.client.runWork({
    ...cmd,
    feedback: '仅保留本轮追问',
    requestId: id(),
    fromRunId: follow.run.runId,
  })
  await f.finish(resumed)
  expect(resumed.run.context?.sourceRunIds).toEqual([])
  await f.finish(await f.client.start('总结', session))
  expect(JSON.parse(f.sent.at(-1)!).messages.slice(1, 3)).toEqual([
    { role: 'user', content: '仅保留本轮追问' }, { role: 'assistant', content: '完成' },
  ])
})

test('旧编程运行补建项目会话，重启保留改名、移动与归档，移出后不可写回或外发原项目历史', async () => {
  const f = setup()
  const opts = await f.bind()
  const session = id()
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const entry = await f.client.start('旧编程记录', session, id(), {
    ...opts,
    initialPreferences: { model: opts.modelId, contextEnabled: false },
  })
  await f.finish(entry)
  expect(f.store.chatState(session)?.preferences).toEqual({ model: opts.modelId, contextEnabled: false })
  const taskId = entry.task.taskId
  const changeId = (await f.client.readTask(taskId)).detail.versions[0]!.changeId
  // Simulate the previous schema where only the work run carried a project.
  const db = new DatabaseSync(f.db!)
  try {
    db.prepare('DELETE FROM chats WHERE id=?').run(session)
    db.exec('ALTER TABLE chat_settings DROP COLUMN contextStartRunId')
  } finally {
    db.close()
  }
  f.restart()
  expect((await f.client.workspace()).chats).toMatchObject([
    { id: session, projectId: f.projectId, title: '旧编程记录' },
  ])
  await f.client.workspace({
    type: 'updateChat',
    id: session,
    title: '已移动',
    projectId: null,
    archived: true,
  })
  f.restart()
  expect((await f.client.workspace()).chats).toMatchObject([
    { id: session, projectId: null, title: '已移动', archived: true },
  ])
  await expect(f.client.start('越界', session, id(), opts)).rejects.toThrow(/项目/)
  await expect(
    f.client.reviewChange({
      type: 'reviewChange',
      decision: 'accepted',
      reviewId: null,
      changeId,
      taskId,
      fromRunId: entry.run.runId,
      requestId: id(),
    }),
  ).rejects.toThrow(/项目/)
  await f.finish(await f.client.start('普通提问', session))
  expect(f.chats.at(-1)?.history).toEqual([])
  expect((await f.client.readChange(taskId, changeId)).files).toHaveLength(1)
  await f.client.workspace({ type: 'deleteChat', id: session })
  f.restart()
  expect((await f.client.workspace()).chats).toEqual([])
  await expect(f.client.readTask(taskId)).rejects.toThrow()
  expect((await f.client.listTasks(f.projectId)).entries).toEqual([])
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('const value')
})

test('目录绑定跨重启保留，更换和解除目录立即使旧任务失效', async () => {
  const f = setup()
  const first = await f.bind()
  f.restart()
  expect(await f.client.binding(f.projectId)).toMatchObject({
    bindingId: first.bindingId, root: f.path, generation: first.generation,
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
  await expect(f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId })).rejects.toThrow(/绑定/)
  expect(f.chats).toHaveLength(0)
})

test('首次请求携带当前分支、目录和真实项目文件，零模型工具调用也有证据，不会传输隐藏文件或宿主路径', async () => {
  const f = setup()
  mkdirSync(join(f.path, '.git'))
  writeFileSync(join(f.path, '.git', 'HEAD'), 'ref: refs/heads/old\n')
  writeFileSync(join(f.path, 'README.md'), '# Atlas\nA map editor\n' + 'long '.repeat(20000))
  writeFileSync(join(f.path, 'package.json'), '{"name":"atlas-demo","scripts":{"dev":"vite"}}')
  writeFileSync(join(f.path, '.env'), 'NEVER_SEND')
  writeFileSync(join(f.path, '.gitignore'), 'README.private.md\n')
  writeFileSync(join(f.path, 'README.private.md'), 'IGNORE_ME')
  mkdirSync(join(f.path, 'src'))
  await f.bind()
  f.restart()
  await f.client.workspace({ type: 'saveProject', project: { id: f.projectId, name: '地图库' } })
  writeFileSync(join(f.path, '.git', 'HEAD'), 'ref: refs/heads/feature/maps\n')
  const session = id()
  const run = await f.finish(await f.client.start('项目介绍', session, id(), { initialProjectId: f.projectId }))
  expect(run.agent).toMatchObject({ tools: 0, outcome: 'complete', spec: { mode: 'coding' } })
  expect(f.chats).toHaveLength(0)
  const msg = JSON.parse(f.sent[0]!).messages
  expect(msg[0].content).not.toContain('Atlas')
  const body = msg.at(-1).content
  for (const expected of ['地图库', 'feature/maps', 'src/', 'README.md', 'A map editor', 'atlas-demo', '项目介绍'])
    expect(body).toContain(expected)
  expect(body).not.toContain(f.path)
  expect(body).not.toMatch(/NEVER_SEND|IGNORE_ME|README.private|\.env|private-snippet/)
  expect(Buffer.byteLength(body)).toBeLessThan(7000)
  const detail = (await f.client.readTask(run.taskId)).detail
  expect(detail.evidence.map(s => s.path)).toEqual(['README.md', 'package.json'])
  expect(readFileSync(f.db!).includes(Buffer.from('A map editor'))).toBe(false)
  writeFileSync(join(f.path, 'README.md'), 'Current overview')
  await f.finish(await f.client.start('再介绍一下', session))
  expect(f.sent.at(-1)).toContain('Current overview')
  expect(f.sent.at(-1)).not.toContain('A map editor')
})

test('默认 8K 窗口首轮能容纳项目概况和全部工具，手动输出上限保持不变', async () => {
  const model = createModel('glm-5.3-flash')
  const f = setup(true, modelLimits(model).contextWindow)
  writeFileSync(join(f.path, 'README.md'), 'Sample project description'.repeat(1500))
  writeFileSync(join(f.path, 'package.json'), '{"name":"small-window"}')
  await f.bind()
  const run = await f.finish(await f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId }))
  expect(run.agent?.outcome).toBe('complete')
  const config = {
    id: id(), name: 'test', protocol: 'chat' as const, providerId: 'custom' as const,
    enabled: true, baseUrl: 'https://example.test',
  }
  const input = JSON.parse(f.sent[0]!)
  expect(input.tools).toHaveLength(6)
  const request = prepareRequest(config, model, input)
  expect(request.body).toContain('Sample project')
  expect(request.body).toContain('small-window')
  expect(JSON.parse(request.body).max_tokens).toBe(modelLimits(model, true).outputTokens)
  model.parameters.maxOutputTokens = 1000
  expect(JSON.parse(prepareRequest(config, model, input).body).max_tokens).toBe(1000)
})

test('没有 README 时主动查看入口，空项目不把无依据的回答当作项目介绍', async () => {
  const f = setup()
  await f.bind()
  const start = () => f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId })
  expect((await f.finish(await start())).agent?.outcome).toBe('complete')
  expect(f.sent[0]).toContain('private-snippet')
  writeFileSync(join(f.path, '.gitignore'), 'main.ts\n')
  const empty = await f.finish(await start())
  expect(empty.agent?.outcome).toBe('partial')
  expect(empty.text).toContain('证据不足')
  expect(f.sent[1]).not.toContain('private-snippet')
  mkdirSync(join(f.path, 'src'))
  writeFileSync(join(f.path, 'src', 'calculator.ts'), 'export function add() {}')
  expect((await f.finish(await start())).agent?.outcome).toBe('complete')
  expect(f.sent[2]).toContain('src/calculator.ts')
  expect(f.sent[2]).toContain('export function add')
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
    const run = await f.finish(await f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId }))
    expect(run.status).toBe('failed')
    expect(run.text).toMatch(/项目目录/)
  }
  expect(f.sent).toHaveLength(0)
  expect(f.chats).toHaveLength(0)
})

test('临时会话只保留项目目录，切换历史保存模式不会复制会话、泄露历史或丢失绑定', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const file = join(dir, 'history.sqlite')
  const projectId = id()
  const root = await selectRoot(dir)
  const temporary = new SqliteRunStore(':memory:', file)
  const first = temporary.work.bind(projectId, root)
  temporary.workspace({ type: 'createChat', id: id(), projectId })
  temporary.close()
  const persistent = new SqliteRunStore(file)
  expect(persistent.work.binding(projectId)).toEqual(first)
  expect(persistent.workspace().chats).toEqual([])
  const chat = id()
  persistent.workspace({ type: 'createChat', id: chat, projectId })
  persistent.close()
  const next = new SqliteRunStore(':memory:', file)
  expect(next.workspace().chats).toEqual([])
  expect(next.work.root(first).path).toBe(dir)
  next.workspace({ type: 'saveProject', project: { id: projectId, name: 'renamed' } })
  next.workspace({ type: 'createChat', id: id(), projectId })
  expect(next.workspace({ type: 'removeProject', id: projectId }).chats[0]?.projectId).toBeNull()
  next.close()
  const reopened = new SqliteRunStore(file)
  expect(reopened.work.binding(projectId)).toBeUndefined()
  expect(reopened.workspace().chats).toMatchObject([{ id: chat, projectId: null }])
  reopened.close()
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
  const opts: CodingOptions = { ...(await f.bind()), intent: 'analyze' }
  const entry = await f.client.start('分析项目名称搜索需要修改的代码和测试', id(), id(), opts)
  expect((await f.finish(entry)).status).toBe('completed')
  const result = await f.client.readTask(entry.task.taskId)
  expect(result.detail.versions).toEqual([])
  expect(result.detail.evidence[0]?.text).toContain('searchChats')
  expect(f.sent[2]).toContain('tests/integration/runtime/workspace.test.ts')
  expect(JSON.parse(f.sent[0]!).tools.map((t: { function: { name: string } }) => t.function.name)).toEqual([
    'list',
    'search',
    'read',
  ])
  expect(f.sent.at(-1)).toContain('TOOL_UNAVAILABLE')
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
  for (const request of f.sent) expect(JSON.stringify(JSON.parse(request).tools)).not.toMatch(/proposeEdits|runCheck/)
  expect(f.sent[2]).toContain('TOOL_UNAVAILABLE')
  expect(approvals).not.toHaveBeenCalled()
  expect((await f.client.readTask(entry.task.taskId)).detail.versions).toEqual([])
  const follow = await f.client.start('普通问题', session)
  expect((await f.finish(follow)).agent?.permission).toBe('read')
  expect(approvals).not.toHaveBeenCalled()
})

test('关闭项目工具后项目请求明确失败，不会改走普通聊天', async () => {
  const f = setup()
  await f.bind()
  vi.stubEnv('FABER_WORKBENCH', '0')
  onTestFinished(() => { vi.unstubAllEnvs() })
  await expect(f.client.start('项目介绍', id(), id(), { initialProjectId: f.projectId })).rejects.toThrow(/已停用/)
  expect(f.chats).toEqual([])
  const local = await f.client.start('/version', id(), id(), { initialProjectId: f.projectId })
  expect((await f.finish(local)).status).toBe('completed')
  expect(f.sent).toEqual([])
})

test('会话切换权限后写回遵循最新权限，完全权限可应用已接受的版本', async () => {
  const f = setup()
  const session = id()
  await f.bind()
  const approvals = vi.fn(() => true)
  f.deny(approvals)
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const entry = await f.client.start('修改变量', session, id(), { initialProjectId: f.projectId })
  expect((await f.finish(entry)).agent?.permission).toBe('project')
  const taskId = entry.task.taskId
  const changeId = (await f.client.readTask(taskId)).detail.versions[0]!.changeId
  const ref = { taskId, changeId, fromRunId: entry.run.runId }
  await f.client.reviewChange({
    ...ref, requestId: id(), type: 'reviewChange', reviewId: null, decision: 'accepted',
  })
  const configure = (permission: 'read' | 'full') => f.client.workspace({
    type: 'configureChat', id: session, preferences: { model: 'default', contextEnabled: true, permission },
  })
  await configure('read')
  const apply = { ...ref, requestId: id(), type: 'applyChangeSet' as const }
  await expect(f.client.runWork(apply)).rejects.toThrow('仅可查看')
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('const value')
  await configure('full')
  expect((await f.finish(await f.client.runWork(apply))).status).toBe('completed')
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('const name')
  expect(approvals).not.toHaveBeenCalled()
})

test('W3/W5 任务去重、存储加密、重启继续、审查旧版本拒绝、应用去重', async () => {
  const f = setup()
  const opts = await f.bind()
  const request = id(),
    session = id()
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const entry = await f.client.start('改名', session, request, opts)
  expect((await f.client.start('改名', session, request, opts)).run.runId).toBe(entry.run.runId)
  await expect(f.client.start('改名', session, request, { ...opts, intent: 'review' })).rejects.toThrow()
  expect((await f.finish(entry)).status).toBe('completed')
  const taskId = entry.task.taskId
  const changeId = (await f.client.readTask(taskId)).detail.versions[0]!.changeId
  const old = { taskId, changeId, fromRunId: entry.run.runId }
  await f.client.reviewChange({
    ...old,
    requestId: id(),
    type: 'reviewChange',
    reviewId: null,
    decision: 'returned',
  })
  f.restart()
  expect(readFileSync(f.db!).includes(Buffer.from('private-snippet'))).toBe(false)
  expect((await f.client.workspace()).chats).toMatchObject([
    { id: session, title: '改名', projectId: f.projectId },
  ])
  expect((await f.client.readChange(taskId, changeId)).files[0]!.after).toContain('const name')
  expect((await f.client.binding(f.projectId))?.bindingId).toBe(opts.bindingId)
  f.calls.push(
    ['read', { path: 'main.ts' }],
    ['proposeEdits', { edits: [{ path: 'main.ts', before: 'name', after: 'label' }] }],
  )
  const next = await f.client.runWork({
    ...old,
    requestId: id(),
    type: 'continueTask',
    feedback: '再改为 label',
  })
  expect((await f.finish(next)).status).toBe('completed')
  const detail = (await f.client.readTask(taskId)).detail
  expect(detail.versions).toHaveLength(2)
  const current = { taskId, changeId: detail.versions[1]!.changeId, fromRunId: next.run.runId }
  await expect(
    f.client.reviewChange({
      ...old,
      requestId: id(),
      type: 'reviewChange',
      reviewId: null,
      decision: 'accepted',
    }),
  ).rejects.toThrow()
  const apply = { ...current, requestId: id(), type: 'applyChangeSet' as const }
  await expect(f.client.runWork(apply)).rejects.toThrow()
  await f.client.reviewChange({
    ...current,
    requestId: id(),
    type: 'reviewChange',
    reviewId: null,
    decision: 'accepted',
  })
  const result = await f.client.runWork(apply)
  expect((await f.finish(result)).status).toBe('completed')
  expect((await f.client.runWork(apply)).run.runId).toBe(result.run.runId)
  await expect(f.client.runWork({ ...apply, requestId: id(), fromRunId: result.run.runId })).rejects.toThrow()
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toBe('const label="private-snippet"')
  expect((await f.client.readTask(taskId)).detail.receipts).toHaveLength(1)
})

test.each([true, false])('W3/W5 丢弃与临时模式不会写回 persistent=%s', async (persistent) => {
  const f = setup(persistent)
  f.calls.push(['read', { path: 'main.ts' }], edit)
  const entry = await f.client.start('改名', id(), id(), await f.bind())
  expect((await f.finish(entry)).status).toBe('completed')
  const taskId = entry.task.taskId
  const changeId = (await f.client.readTask(taskId)).detail.versions[0]!.changeId
  const target = { taskId, changeId, fromRunId: entry.run.runId }
  await f.client.reviewChange({
    ...target,
    type: 'reviewChange',
    reviewId: null,
    requestId: id(),
    decision: persistent ? 'discarded' : 'accepted',
  })
  await expect(f.client.runWork({ ...target, type: 'applyChangeSet', requestId: id() })).rejects.toThrow()
  expect(readFileSync(join(f.path, 'main.ts'), 'utf8')).toContain('const value')
})

test('W5 首个文件写入，第二个派发登记后丢失确认，重启不重复写回', async () => {
  const f = setup()
  const opts = await f.bind()
  writeFileSync(join(f.path, 'next.ts'), 'const other=123')
  f.calls.push(
    ['read', { path: 'main.ts' }],
    ['read', { path: 'next.ts' }],
    [
      'proposeEdits',
      {
        edits: [
          { path: 'main.ts', before: 'value', after: 'renamed' },
          { path: 'next.ts', before: '123', after: '456' },
        ],
      },
    ],
  )
  const entry = await f.client.start('修改两个文件', id(), id(), opts)
  await f.finish(entry)
  const taskId = entry.task.taskId
  const changeId = (await f.client.readTask(taskId)).detail.versions.at(-1)!.changeId
  const ref = { taskId, fromRunId: entry.run.runId, changeId }
  const accept = {
    ...ref,
    type: 'reviewChange' as const,
    reviewId: null,
    decision: 'accepted' as const,
    requestId: id(),
  }
  await f.client.reviewChange(accept)
  await f.client.reviewChange(accept)
  await expect(f.client.reviewChange({ ...accept, requestId: id(), decision: 'returned' })).rejects.toThrow(
    '决定已更新',
  )
  const update = f.store.update.bind(f.store)
  vi.spyOn(f.store, 'update').mockImplementation((run, rev, record) => {
    update(run, rev, record)
    if (record?.action?.key === 'file-1' && record.action.state === 'dispatchCommitted')
      throw Error('lost ack')
  })
  const request = { ...ref, type: 'applyChangeSet' as const, requestId: id() }
  const applied = await f.client.runWork(request)
  expect((await f.finish(applied)).status).toBe('interrupted')
  f.restart()
  const { detail } = await f.client.readTask(taskId)
  expect(detail.receipts.map((r) => r.state)).toEqual(['succeeded', 'unknown'])
  expect((await f.client.runWork(request)).run.runId).toBe(applied.run.runId)
  await expect(f.client.unbindWorkspace(opts.bindingId, opts.generation)).rejects.toThrow()
  const check = await f.client.runWork({
    ...ref,
    type: 'inspectChange',
    fromRunId: applied.run.runId,
    requestId: id(),
  })
  expect((await f.finish(check)).status).toBe('completed')
  expect((await f.client.readTask(taskId)).detail.comparison.map((x) => x.state)).toEqual([
    'candidate',
    'base',
  ])
  await f.client.reconcileCall(applied.run.runId, detail.receipts[1]!.callId)
  expect((await f.client.readTask(taskId)).detail.receipts.map((r) => r.state)).toEqual([
    'succeeded',
    'reviewed',
  ])
  expect(readFileSync(join(f.path, 'next.ts'), 'utf8')).toContain('123')
})
