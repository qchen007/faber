import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createDesktopHost } from '@desktop/runtime/bootstrap/execution'
import { SqliteRunStore } from '@faber/adapters/storage'
import type { Prompt } from '@faber/kernel'
import { isActive, UserError, type ModelRoute } from '@faber/runtime'
import { createClient, type Entry } from '@faber/sdk'

function route(name: string, contextWindow = 8192): ModelRoute {
  return {
    ref: { id: crypto.randomUUID(), connectionId: crypto.randomUUID(), revision: 1, name },
    contextWindow,
    outputTokens: 64,
  }
}

function setup(file?: string) {
  const db = new SqliteRunStore(file ?? ':memory:')
  const a = route('A')
  const b = route('B', 144)
  const routes = new Map([
    ['default', a],
    [a.ref.id, a],
    [b.ref.id, b],
  ])
  const sent: Prompt[] = []
  const host = createDesktopHost(
    db,
    {
      async *generate(prompt, signal) {
        sent.push(prompt)
        if (prompt.input === 'fail') throw new UserError('失败')
        if (prompt.input === 'wait') {
          yield '临时'
          await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
        }
        yield '答' + sent.length
      },
    },
    (id) => routes.get(id),
  )
  const client = createClient({ request: async (command) => host.request(command) })
  const id = crypto.randomUUID()
  async function finish(pending: Promise<Entry>) {
    const { run } = await pending
    await vi.waitFor(() => expect(isActive(db.find(run.runId)!.run.status)).toBe(false), { interval: 2 })
    return client.read(run.runId)
  }
  const send = (input: string, session: string = id) => finish(client.start(input, session))
  const configure = (model: string, contextEnabled = true) =>
    client.workspace({ type: 'configureChat', id, preferences: { model, contextEnabled } })
  onTestFinished(() => db.close())
  return { db, client, id, a, b, sent, routes, send, finish, configure }
}

test('同会话只保留成功文本，命令、草稿、其他会话、失败及取消的片段不参与推理', async () => {
  const { client, id, a, b, sent, send, configure, routes } = setup()
  const first = await send('第一轮')
  await send('/help')
  await send('/skill create 草稿')
  await send('fail')
  const waiting = await client.start('wait', id)
  await expect(client.start('并发', id)).rejects.toMatchObject({ code: 'CONFLICT' })
  await expect(client.workspace({ type: 'resetContext', id })).rejects.toMatchObject({ code: 'CONFLICT' })
  await configure(b.ref.id)
  expect((await client.read(waiting.run.runId)).run.model).toEqual(a.ref)
  expect((await send('独立会话', crypto.randomUUID())).run.model).toEqual(a.ref)
  expect(sent.at(-1)?.history).toEqual([])
  await client.cancel(waiting.run.runId)
  const next = await send('第二轮')
  expect(next.run.model).toEqual(b.ref)
  expect(next.run.context?.sourceRunIds).toEqual([first.run.runId])
  expect(sent.at(-1)).toEqual({ input: '第二轮', history: [{ user: '第一轮', assistant: '答1' }] })
  routes.delete(b.ref.id)
  await expect(send('禁止自动切换')).rejects.toMatchObject({ code: 'CONFLICT' })
  await configure('local')
  await expect(send('本地模式')).rejects.toMatchObject({ code: 'CONFLICT' })
  expect((await send('/version')).run.status).toBe('completed')
  await configure('default')
  expect((await send('跟随默认')).run.model).toEqual(a.ref)
})

test('首次偏好与提交原子保存，核对保留选项；重试固定原模型和当时的历史引用', async () => {
  const { id, db, client, sent, send, finish, configure, b } = setup()
  const key = crypto.randomUUID()
  const options = { initialPreferences: { model: b.ref.id, contextEnabled: true } }
  const first = await finish(client.start('first', id, key, options))
  expect(first.run.model).toEqual(b.ref)
  expect(db.chatState(id)?.preferences).toEqual(options.initialPreferences)
  await expect(client.start('first', id, key, { single: true })).rejects.toMatchObject({ code: 'CONFLICT' })
  await expect(client.start('second', id, crypto.randomUUID(), options)).rejects.toMatchObject({
    code: 'CONFLICT',
  })
  const second = await send('second')
  await configure('default')
  expect((await client.start('first', id, key, options)).run.runId).toBe(first.run.runId)
  expect(sent).toHaveLength(2)
  await send('later')
  const replacement = await finish(client.retry(first.task.taskId))
  const retry = await finish(client.retry(second.task.taskId))
  expect(retry.run.context).toEqual(second.run.context)
  expect(retry.run.model).toEqual(b.ref)
  expect(sent.at(-1)).toEqual(sent[1])
  expect(sent.at(-1)?.history[0]?.assistant).toBe(first.run.text)
  const latest = await send('next')
  expect(latest.run.context?.sourceRunIds.slice(0, 2)).toEqual([replacement.run.runId, retry.run.runId])
  expect(sent.at(-1)?.history.map((turn) => turn.user)).toEqual(['first', 'second', 'later'])
})

test('小窗口重算预算，单次跳过、会话关闭和重置分别生效，重试不越过起点', async () => {
  const { id, client, sent, b, send, finish, configure } = setup()
  await send('x'.repeat(500))
  await send('短')
  await configure(b.ref.id)
  const small = await send('继续')
  expect(small.run.context?.truncated).toBe(true)
  expect(sent.at(-1)?.history.map((t) => t.user)).toEqual(['短'])
  await expect(send('字'.repeat(500))).rejects.toMatchObject({ code: 'CONFLICT' })
  await configure('default')
  const single = await finish(client.start('单次', id, crypto.randomUUID(), { single: true }))
  expect(single.run.context?.mode).toBe('single')
  expect(sent.at(-1)?.history).toEqual([])
  expect((await send('恢复')).run.context?.sourceRunIds).toHaveLength(4)
  await configure('default', false)
  expect((await send('关闭')).run.context?.sourceRunIds).toEqual([])
  await expect(client.retry(small.task.taskId)).rejects.toMatchObject({ code: 'CONFLICT' })
  await configure('default')
  await client.workspace({ type: 'resetContext', id })
  await expect(client.retry(small.task.taskId)).rejects.toMatchObject({ code: 'CONFLICT' })
  const fresh = await send('重新开始')
  expect(fresh.run.context?.sourceRunIds).toEqual([])
  expect((await send('继续')).run.context?.sourceRunIds).toEqual([fresh.run.runId])
  expect(await client.conversation(id)).toHaveLength(8)
})

test('重开数据库恢复上下文和选择，删除会话同步删除所有关联记录', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'faber-context-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'history.sqlite')
  const { id, send, configure, b, client } = setup(file)
  const old = await send('起点')
  await configure(b.ref.id)
  await client.workspace({ type: 'resetContext', id })
  const first = await send('新问题')
  const second = await send('追问')
  const reopened = new SqliteRunStore(file)
  try {
    expect(reopened.chatState(id)).toMatchObject({
      preferences: { model: b.ref.id },
      contextStartTaskId: old.task.taskId,
    })
    expect(reopened.find(second.run.runId)?.run.context?.sourceRunIds).toEqual([first.run.runId])
    reopened.workspace({ type: 'deleteChat', id })
  } finally {
    reopened.close()
  }
  const check = new DatabaseSync(file)
  try {
    for (const table of ['run_contexts', 'chat_settings', 'run_models']) {
      expect(check.prepare('SELECT * FROM ' + table).all()).toEqual([])
    }
  } finally {
    check.close()
  }
})
