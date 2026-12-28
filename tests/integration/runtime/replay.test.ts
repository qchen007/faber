import { expect, test } from 'vitest'
import { fixture } from '../../fixtures/runtime'

test('查询能力不会创建运行，重复读取与按游标回放不触发执行', async () => {
  const { client } = fixture()
  await client.describe()
  expect(await client.history()).toEqual([])
  const { run } = await client.start('/version')
  expect(run.status).toBe('queued')
  const result = await client.read(run.runId)
  expect(result.run.status).toBe('completed')
  expect(await client.read(run.runId)).toEqual(result)
  expect((await client.events(run.runId)).map(e => e.status)).toEqual(['queued', 'running', 'completed'])
  expect((await client.events(run.runId, 2)).map(e => e.sequence)).toEqual([3])
  expect(await client.history()).toEqual([result])
  await expect(client.read(crypto.randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' })
})

test('重复请求去重，冲突请求被拒，显式重试保留原任务', async () => {
  const { client } = fixture()
  const session = crypto.randomUUID()
  const key = crypto.randomUUID()
  const first = await client.start('/help', session, key)
  const duplicate = await client.start('/help', session, key)
  expect(duplicate.run.runId).toEqual(first.run.runId)
  await expect(client.start('/version', session, key)).rejects.toMatchObject({ code: 'CONFLICT' })
  const retry = await client.retry(first.task.taskId)
  expect(retry.task).toEqual(first.task)
  expect(retry.run.runId).not.toBe(first.run.runId)
  expect(await client.history()).toHaveLength(2)
})
