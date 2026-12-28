import { expect, test, vi } from 'vitest'
import { fixture } from '../../fixtures/runtime'

test('执行中的取消会通知执行器，迟到的结果不能覆盖取消状态', async () => {
  let resolve!: (value: string) => void
  const promise = new Promise<string>(done => { resolve = done })
  const execute = vi.fn((_input: string, _signal: AbortSignal) => promise)
  const { client } = fixture({ commands: { suggestions: [], execute } })
  const { task, run } = await client.start('/wait')
  expect((await client.read(run.runId)).run.status).toBe('running')
  await expect(client.retry(task.taskId)).rejects.toMatchObject({ code: 'CONFLICT' })
  const cancelled = await client.cancel(run.runId)
  expect(cancelled.run.status).toBe('cancelled')
  expect(execute.mock.calls[0]![1].aborted).toBe(true)
  resolve('迟到的结果')
  await promise
  expect(await client.read(run.runId)).toEqual(cancelled)
})

test('任务时限不依赖 IPC 超时，内部错误不会原样返回给界面', async () => {
  const execute = vi.fn(() => new Promise<string>(() => {}))
  const { client } = fixture({ commands: { suggestions: [], execute } }, 5)
  const { run } = await client.start('/hang')
  await vi.waitFor(async () => expect((await client.read(run.runId)).run.status).toBe('failed'))
  execute.mockImplementationOnce(() => { throw new Error('private details') })
  const failed = await client.start('/fail')
  expect((await client.read(failed.run.runId)).run.text).toBe('任务执行失败。')
})
