import { expect, test, vi } from 'vitest'
import { runTurn } from '@faber/kernel'
import { transition, type Run } from '@faber/domain'

const task = { taskId: crypto.randomUUID(), sessionId: crypto.randomUUID(), input: '你好', createdAt: Date.now() }

test('内核通过模型接口获取文本，斜杠命令不调用模型', async () => {
  const signal = new AbortController().signal
  const execute = vi.fn(() => 'help')
  const generate = vi.fn(async function* () { yield '你'; yield '好' })
  const ports = { model: { generate }, commands: { suggestions: [], execute } }
  expect(await runTurn(task, ports, signal)).toBe('你好')
  expect(await runTurn({ ...task, input: '/help' }, ports, signal)).toBe('help')
  expect(generate).toHaveBeenCalledTimes(1)
  expect(execute).toHaveBeenCalledTimes(1)
})

test('终态不可再修改，排队中的任务不能直接完成', () => {
  const queued: Run = {
    runId: crypto.randomUUID(), taskId: task.taskId, sequence: 1, updatedAt: Date.now(),
    status: 'queued', text: '',
  }
  expect(() => transition(queued, 'completed')).toThrow()
  const done = transition(transition(queued, 'running'), 'completed')
  expect(() => transition(done, 'cancelled')).toThrow()
})
