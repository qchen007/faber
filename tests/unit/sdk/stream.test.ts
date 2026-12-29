import { expect, test, vi } from 'vitest'
import { eventCursor, watchEvents } from '@faber/sdk'

test('独立游标跳过重复与其他运行的通知，缺帧后可按原序号补读', () => {
  const event = { runId: crypto.randomUUID(), sequence: 3, status: 'completed', updatedAt: 1 } as const
  const cursor = eventCursor(event.runId, 1)
  expect(cursor.accept(event)).toBe('gap')
  expect(cursor.after).toBe(1)
  expect(cursor.accept({ ...event, sequence: 2, runId: crypto.randomUUID() })).toBe('ignored')
  expect(cursor.accept({ ...event, sequence: 2, status: 'running' })).toBe('accepted')
  expect(cursor.accept(event)).toBe('accepted')
  expect(cursor.accept(event)).toBe('ignored')
  expect(cursor.after).toBe(3)
})

test('缺帧从连续游标补读，重复通知不触发额外刷新', async () => {
  const runId = crypto.randomUUID()
  const event = { runId, sequence: 3, status: 'completed', updatedAt: 1 } as const
  const read = vi.fn()
  const replay = vi.fn(async () => [{ ...event, sequence: 2, status: 'running' as const }, event])
  const notify = watchEvents([{ runId, sequence: 1 }], replay, read)
  await Promise.all([notify(event), notify(event)])
  await notify(event)
  expect(replay).toHaveBeenCalledWith(runId, 1)
  expect(replay).toHaveBeenCalledTimes(1)
  expect(read).toHaveBeenCalledTimes(1)
  expect(read).toHaveBeenCalledWith(runId)
})
