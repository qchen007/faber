import { expect, test } from 'vitest'
import { buildContext } from '@faber/kernel'
import { createModel, modelLimits } from '@faber/runtime/domain'

const limits = { contextWindow: 128, outputTokens: 32, maxTurns: 10, maxBytes: 1024 }
const candidates = ['3', '2', '1'].map(runId => ({ runId, user: '问' + runId, assistant: '答' + runId }))

test('完整轮次从近到远计入预算，出站顺序从早到晚，留出输出与安全空间', () => {
  const plan = buildContext('追问', candidates, { ...limits, contextWindow: 104 }, text => text.length)
  expect(plan?.snapshot).toEqual({ sourceRunIds: ['2', '3'], estimatedTokens: 40, contextWindow: 104, truncated: true })
  expect(plan?.history).toEqual([{ user: '问2', assistant: '答2' }, { user: '问3', assistant: '答3' }])
  expect(buildContext('太长'.repeat(100), candidates, limits)).toBeUndefined()
})

test('按 UTF-8 字节与轮次双重限制，单轮过长时不跳过它去拼接更早记录', () => {
  expect(buildContext('a', candidates, { ...limits, maxBytes: 9 })?.snapshot.sourceRunIds).toEqual(['3'])
  expect(buildContext('a', candidates, { ...limits, maxTurns: 1 })?.snapshot.sourceRunIds).toEqual(['3'])
  const huge = { ...candidates[0]!, assistant: 'a'.repeat(1025) }
  expect(buildContext('a', [huge, ...candidates], limits)?.snapshot).toMatchObject({ truncated: true, sourceRunIds: [] })
  expect(buildContext('hi', [], limits)?.snapshot.truncated).toBe(false)
})

test('缺省窗口按 8K 估算，输出受模型上限约束，思考预算仅预留一次', () => {
  const model = createModel('test')
  expect(modelLimits(model)).toEqual({ contextWindow: 8192, outputTokens: 4096 })
  model.maxOutput = 500
  expect(modelLimits(model).outputTokens).toBe(500)
  model.maxOutput = 8000
  model.parameters = { thinkingBudget: 5100 }
  expect(modelLimits(model).outputTokens).toBe(6124)
  model.parameters.maxOutputTokens = 5500
  expect(modelLimits(model).outputTokens).toBe(5500)
})
