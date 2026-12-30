import { expect, test, vi } from 'vitest'
import { ActionGate, type Consent, type OperationRequest, type DispatchContext } from '@faber/actions'

function fixture() {
  const ac = new AbortController()
  const decide: DispatchContext['decide'] = async (c) => ({ ...c, choice: 'once' }) as Consent
  const ctx: DispatchContext = {
    signal: ac.signal,
    ready: async () => {},
    deadlineAt: Date.now() + 2000,
    decide,
    log: vi.fn(),
  }
  const perform = vi.fn(async () => 1)
  const req: OperationRequest<number> = {
    key: 'a',
    title: 'write',
    detail: 'target',
    payload: 'abc',
    perform,
    scope: {
      subject: 'R',
      target: 'A',
      effect: 'write',
      capability: 'export',
      version: '1',
      purpose: 'export',
      material: 'v1',
    },
    authority: () => ({ isolated: true, enabled: true, version: '1', resources: ['A'], ceiling: ['write'] }),
  }
  return { ac, ctx, req, perform, gate: new ActionGate(ctx) }
}

test('T05 单次派发，重复申请和旧挑战无效', async () => {
  const f = fixture()
  const results = await Promise.allSettled([f.gate.invoke(f.req), f.gate.invoke(f.req)])
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
  expect(f.perform).toHaveBeenCalledTimes(1)
  const stale = fixture()
  stale.ctx.decide = async (c) => ({ ...c, nonce: 'stale', choice: 'once' })
  await expect(stale.gate.invoke(stale.req)).rejects.toThrow('拒绝')
  expect(stale.perform).not.toHaveBeenCalled()
})

test.each(['authorized', 'dispatchCommitted'])('T06 %s 后取消不会执行', async (state) => {
  const f = fixture()
  f.ctx.log = (a) => {
    if (a.state === state) f.ac.abort()
  }
  await expect(f.gate.invoke(f.req)).rejects.toThrow()
  expect(f.perform).not.toHaveBeenCalled()
})
test('T15 暂停使未消费的批准失效，恢复后重新审批，只派发一次', async () => {
  const f = fixture()
  let version = 0
  f.ctx.controlVersion = () => version
  const approvals: string[] = []
  f.ctx.decide = async (c) => {
    approvals.push(c.approvalId)
    if (!version) version = 2
    return { ...c, choice: 'once' }
  }
  await f.gate.invoke(f.req)
  expect(new Set(approvals).size).toBe(2)
  expect(f.perform).toHaveBeenCalledTimes(1)
})
