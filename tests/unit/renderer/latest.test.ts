import { latestReader } from '@desktop/renderer/state/latest'
import { expect, test, vi } from 'vitest'

test('先请求 A 后请求 B，B 先返回，迟到的 A 不覆盖 B', async () => {
  const reader = latestReader()
  const show = vi.fn()
  const error = vi.fn()
  let resolveA!: (value: string) => void
  const a = new Promise<string>((resolve) => {
    resolveA = resolve
  })
  const pending = reader.read(() => a, show, error)
  await reader.read(async () => 'B', show, error)
  resolveA('A')
  await pending
  expect(show.mock.calls).toEqual([['B']])
  expect(error).not.toHaveBeenCalled()
})

test('切换到空聊天忽略旧错误，工作区读取独立完成', async () => {
  const conversation = latestReader()
  const workspace = latestReader()
  const show = vi.fn()
  const error = vi.fn()
  const loading = conversation.read(
    async () => {
      throw new Error('旧会话')
    },
    show,
    error,
  )
  const listing = workspace.read(async () => '工作区', show, error)
  conversation.invalidate()
  await Promise.all([loading, listing])
  expect(show.mock.calls).toEqual([['工作区']])
  expect(error).not.toHaveBeenCalled()
})
