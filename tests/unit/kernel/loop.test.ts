import { test, expect } from 'vitest'
import { advance, joinResults, ProgressGuard } from '@faber/kernel'

test('T14 回填稳定排序，重复或缺失标识不接受，重复无进展停止', () => {
  const calls = ['a', 'b'].map((id) => ({ id, name: 'read', arguments: '{}' }))
  const results = ['b', 'a'].map((id) => ({ id, content: id }))
  expect(joinResults(calls, results).map((m) => m.content)).toEqual(['a', 'b'])
  expect(() => joinResults(calls, results.slice(1))).toThrow()
  expect(() => joinResults(calls, [results[0]!, results[0]!])).toThrow()
  const guard = new ProgressGuard()
  guard.observe('key', 'x')
  guard.observe('key', 'x')
  expect(guard.blocked('key')).toBe(true)
})
test('T15 预算、最后一次生成、截止时间', () => {
  const frame = { turns: 7, tools: 1, tokensLeft: 8000, cancelled: false, deadlineAt: 100 }
  expect(advance(frame, 10)).toEqual({ kind: 'requestModel', finalOnly: true })
  expect(advance(frame, 100).kind).toBe('stop')
  expect(advance({ ...frame, tokensLeft: 0 }, 10).kind).toBe('stop')
  expect(
    advance({ ...frame, turns: 8 }, 10, { calls: [{ id: 'call', name: 'write', arguments: '{}' }], text: '' })
      .kind,
  ).toBe('stop')
})
