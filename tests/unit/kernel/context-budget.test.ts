import { test, expect } from 'vitest'
import { selectGroups, UsageLedger } from '@faber/kernel'

const limits = { window: 32768, output: 4096, protocol: 512, reserve: 1024 }
const groups = [5120, 6000, 8000, 6000, 3000].map((tokens, i) => ({
  id: String(i),
  items: [tokens],
  sources: i >= 3 ? ['B'] : ['A'],
  history: i === 4,
  required: i === 0,
  priority: 10 - i,
  summary: i === 4 ? [700] : undefined,
}))
const cost = (x: number[]) => x.reduce((a, b) => a + b, 0)
test('T09 预算按整组裁剪，预占防止透支与重复结算', () => {
  expect(selectGroups(groups, limits, cost, new Set()).left).toBe(1316)
  expect(() => selectGroups(groups, { ...limits, window: 10 }, cost, new Set())).toThrow('CONTEXT_REQUIRED')
  const ledger = new UsageLedger(100, 100)
  expect(() => ledger.reserve('A', 50)).toThrow('PRICE_UNAVAILABLE')
  ledger.reserve('A', 60, 1)
  expect(() => ledger.reserve('B', 50, 1)).toThrow('BUDGET')
  ledger.settle('A', 40)
  ledger.settle('A', 40)
  expect(ledger.remaining).toBe(60)
})
test('T10 撤权排除派生摘要，单次模式保留本次交互', () => {
  expect(selectGroups(groups, limits, cost, new Set(['B'])).messages).toEqual([5120, 6000, 8000])
  expect(selectGroups(groups, limits, cost, new Set(), true).messages).toEqual([5120, 6000, 8000, 6000])
})
