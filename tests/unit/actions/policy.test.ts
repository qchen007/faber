import { test, expect } from 'vitest'
import { RunPolicy, type Scope, type Authority } from '@faber/actions'
import { toolView } from '@faber/extensions'

test('T04 目录与授权的交集', () => {
  const tool = {
    name: 'read',
    source: 'builtin',
    version: '1',
    description: 'read',
    parameters: {},
    effect: 'read' as const,
  }
  const view = toolView([tool])
  expect(view.resolve('read', [])).toBeUndefined()
  expect(view.resolve('read', [{ ...tool, version: '2' }])).toBeUndefined()
  const p = new RunPolicy()
  const a: Authority = { enabled: true, version: '1', ceiling: ['read'], resources: ['A'], isolated: true }
  const s: Scope = {
    subject: 'run',
    target: 'A',
    capability: 'read',
    version: '1',
    purpose: 'weekly',
    material: 'v1',
    effect: 'read',
  }
  expect(p.evaluate(s, a)).toBe('ask')
  p.grant(s)
  expect(p.evaluate(s, a)).toBe('allow')
  for (const patch of [{ parent: [] }, { version: '2' }, { enabled: false }, { isolated: false }])
    expect(p.evaluate(s, { ...a, ...patch })).toBe('deny')
  expect(p.evaluate({ ...s, effect: 'model' }, a)).toBe('deny')
  p.revoke(s)
  expect(p.evaluate(s, a)).toBe('deny')
})
