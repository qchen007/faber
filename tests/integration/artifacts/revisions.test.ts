import { expect, test } from 'vitest'
import { changedLines, firstRevision } from '@faber/artifacts'
import { transition } from '@faber/runtime'
import { fixture } from '../../fixtures/runtime'

test.each(['skill', 'plugin'])('%s 草稿修订不重跑任务，重试创建独立的产物', async kind => {
  const { client } = fixture()
  const submitted = await client.start('/' + kind + ' create 周报')
  const original = await client.read(submitted.run.runId)
  const id = original.artifactId!
  const [first] = await client.revisions(id)
  expect(first).toMatchObject({ version: 1, kind, runId: original.run.runId })
  expect(original.run.text).toContain(first!.content)
  const text = first!.content + '\n补充说明'
  const next = await client.revise(id, first!.revisionId, text)
  expect(next).toHaveLength(2)
  expect(next[0]).toEqual(first)
  expect(next[1]).toMatchObject({ content: text, version: 2, kind })
  expect(await client.revise(id, next[1]!.revisionId, text)).toEqual(next)
  await expect(client.revise(id, first!.revisionId, '过时编辑')).rejects.toMatchObject({ code: 'CONFLICT' })
  expect(await client.revisions(id)).toEqual(next)
  expect(await client.history()).toEqual([original])
  expect(await client.events(original.run.runId)).toHaveLength(3)
  const retry = await client.retry(original.task.taskId)
  const retried = await client.read(retry.run.runId)
  expect(retried.artifactId).toBeDefined()
  expect(retried.artifactId).not.toBe(id)
})

test('草稿持久化失败时一并回滚终态与事件', async () => {
  const { client, store } = fixture({ suggestions: [], execute: () => new Promise<string>(() => {}) })
  const { run } = await client.start('/wait')
  const running = store.find(run.runId)!.run
  const invalid = firstRevision(crypto.randomUUID(), { kind: 'plugin', content: '{}' })
  expect(() => store.update(transition(running, 'completed'), invalid)).toThrow('不匹配')
  expect(store.find(run.runId)!.run).toEqual(running)
  expect(store.events(run.runId, 0)).toHaveLength(2)
  expect(store.revisions(invalid.artifactId)).toEqual([])
  await client.cancel(run.runId)
})

test('只有成功生成内容的 Creator 才有产物', async () => {
  const { client } = fixture()
  for (const input of ['/skill create', '/version', '/unknown', '普通文本']) {
    const entry = await client.start(input)
    expect((await client.read(entry.run.runId)).artifactId).toBeUndefined()
  }
  await expect(client.revisions(crypto.randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' })
})

test('差异保留共同前缀、后缀和换行位置', () => {
  expect(changedLines('a\nb\nc', 'a\nx\ny\nc')).toEqual({ line: 2, removed: ['b'], added: ['x', 'y'] })
  expect(changedLines('a\na', 'a')).toEqual({ line: 2, removed: ['a'], added: [] })
})
