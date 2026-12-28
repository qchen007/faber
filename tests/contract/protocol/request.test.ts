import { expect, test } from 'vitest'
import { protocolCommand, response } from '@faber/protocol'

test('请求去除首尾空白，拒绝未知字段、空输入和无效标识', () => {
  const start = { type: 'start', input: ' /help ', sessionId: crypto.randomUUID(), requestId: crypto.randomUUID() }
  expect(protocolCommand.parse(start)).toEqual({ ...start, input: '/help' })
  for (const invalid of [
    { ...start, input: ' ' }, { ...start, input: 'x'.repeat(4001) }, { ...start, requestId: '' },
    { ...start, elevated: true }, { type: 'read', runId: 'abc' }, { type: 'exec' },
    { type: 'events', runId: crypto.randomUUID(), after: -1 },
  ]) {
    expect(protocolCommand.safeParse(invalid).success).toBe(false)
  }
  expect(response.safeParse({ kind: 'entry', entry: null }).success).toBe(false)
})
