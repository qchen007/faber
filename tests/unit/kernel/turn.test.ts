import { expect, test, vi } from 'vitest'
import { desktopCommands } from '@desktop/runtime/bootstrap/commands'
import { runTurn } from '@faber/kernel'
import { transition, type Run } from '@faber/runtime/domain'

const task = { taskId: crypto.randomUUID(), sessionId: crypto.randomUUID(), input: '你好', createdAt: Date.now() }

test('内核通过模型接口获取文本，斜杠命令不调用模型', async () => {
  const signal = new AbortController().signal
  const generate = vi.fn(async function* () { yield '你'; yield '好' })
  const executor = desktopCommands((input, abort) => runTurn(input, { generate }, abort))
  expect(await executor.execute(task.input, signal)).toBe('你好')
  expect(await executor.execute('/help', signal)).toContain('/version')
  expect(() => executor.execute('/unknown', signal)).toThrow('没有找到')
  expect(generate).toHaveBeenCalledTimes(1)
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
