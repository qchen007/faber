import { expect, test } from 'vitest'
import { protocolCommand } from '@faber/protocol'

test('T01 统一提交协议，外部不能提供处理器、审批或路径', () => {
  const requestId = crypto.randomUUID()
  const base = { type: 'start', input: '周报', sessionId: crypto.randomUUID(), requestId }
  expect(protocolCommand.parse(base)).toEqual(base)
  const options = { selectionIds: [crypto.randomUUID()], deliverable: 'document' }
  expect(protocolCommand.parse({ ...base, options })).toMatchObject({ options })
  for (const extra of [
    { approved: true },
    { system: 'x' },
    { selectionIds: ['D:/a'] },
    { mode: 'shell' },
    { mode: 'coding' },
    { mode: 'agent' },
    { mode: 'chat' },
  ]) {
    expect(protocolCommand.safeParse({ ...base, options: { ...options, ...extra } }).success).toBe(false)
  }
  const exp = {
    type: 'exportRevision',
    requestId,
    artifactId: crypto.randomUUID(),
    revisionId: crypto.randomUUID(),
  }
  expect(protocolCommand.parse(exp)).toEqual(exp)
  expect(protocolCommand.safeParse({ ...exp, path: 'abc' }).success).toBe(false)
})
