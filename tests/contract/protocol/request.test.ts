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

test('草稿操作校验版本标识、非空内容与允许的字段', () => {
  const edit = { type: 'revise', artifactId: crypto.randomUUID(), baseRevisionId: crypto.randomUUID(), content: '  原文\n' }
  expect(protocolCommand.parse(edit)).toEqual(edit)
  for (const invalid of [
    { ...edit, baseRevisionId: undefined }, { ...edit, content: '  ' },
    { ...edit, content: 'x'.repeat(64001) }, { ...edit, runId: crypto.randomUUID() },
    { ...edit, install: true }, { type: 'revisions', artifactId: '' },
  ]) expect(protocolCommand.safeParse(invalid).success).toBe(false)
})
