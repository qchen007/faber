import { clearAccepted, edit } from '@desktop/renderer/features/chat/use-chat-inputs'
import { dispatch, type Request } from '@desktop/renderer/state/submission'
import { createClient } from '@faber/sdk'
import { expect, test } from 'vitest'
import { fixture } from '../../fixtures/runtime'

const sessionId = crypto.randomUUID()
const input = '/skill create 周报'

test('宿主已受理但首次响应丢失，原键核对不会多建任务、运行或草稿，也不会清空后续输入', async () => {
  const { host } = fixture()
  let drop = true
  const client = createClient({
    async request(command) {
      const result = host.request(command)
      if (drop && command.type === 'start' && result.kind === 'entry') {
        drop = false
        return { kind: 'error', code: 'TIMEOUT', message: '丢弃首次响应' }
      }
      return result
    },
  })
  const request: Request = {
    sessionId,
    input,
    requestId: crypto.randomUUID(),
    source: 'editor',
    editVersion: 1,
  }
  const original = edit({}, sessionId, input)
  const result = await dispatch(client, request)
  if (result.status !== 'uncertain') throw new Error('未进入待核对状态')
  const switched = edit(original, 'other', '另一个会话')
  const retyped = edit(edit(switched, sessionId, ''), sessionId, input)
  expect(await dispatch(client, result.request)).toEqual({ status: 'accepted' })
  expect(clearAccepted(retyped, result.request)).toBe(retyped)
  const cleared = clearAccepted(switched, result.request)
  expect(cleared[sessionId]?.text).toBe('')
  expect(cleared.other?.text).toBe('另一个会话')
  await expect.poll(async () => (await client.workspace()).drafts.length).toBe(1)
  expect(await client.history()).toHaveLength(1)
})

test('补全清理原前缀，独立快捷命令、重试和计划不消费聊天输入', () => {
  const inputs = edit({}, sessionId, '/')
  const accepted = clearAccepted(inputs, { sessionId, input: '/help', source: 'completion', editVersion: 1 })
  expect(accepted[sessionId]?.text).toBe('')
  for (const source of ['schedule', 'shortcut'] as const) {
    expect(clearAccepted(inputs, { sessionId, input, source })).toBe(inputs)
  }
  expect(clearAccepted(inputs, { sessionId, source: 'retry', taskId: 't' })).toBe(inputs)
})
