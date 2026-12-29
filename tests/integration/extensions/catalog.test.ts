import { expect, test, vi } from 'vitest'
import { CommandCatalog } from '@faber/extensions'
import { createExecutor } from '@faber/runtime'
import { createPolicy, invoke } from '@faber/actions'
import { help } from '@builtin/commands/system/help'

const signal = new AbortController().signal

test('来源撤权和停用对可见性、执行和旧绑定同时生效', () => {
  const execute = vi.fn(() => 'ok')
  const item = { declaration: help, source: 'system', permissions: ['read'], version: '1', execute }
  const grants = new Map([['system', ['read']]])
  const permits = createPolicy(grants)
  const catalog = new CommandCatalog([item])
  const executor = createExecutor(catalog, permits)
  expect(executor.suggestions).toHaveLength(1)
  expect(executor.execute('/help', signal)).toBe('ok')
  grants.clear()
  expect(executor.suggestions).toHaveLength(0)
  expect(() => executor.execute('/help', signal)).toThrow('未授权')
  grants.set('system', ['read'])
  const selected = catalog.enabled()[0]!
  catalog.setEnabled('system', false)
  expect(executor.suggestions).toHaveLength(0)
  expect(() => executor.execute('/help', signal)).toThrow('没有找到')
  expect(() => invoke(selected, id => catalog.find(id), permits, '', signal)).toThrow('未授权')
  const upgraded = new CommandCatalog([{ ...item, version: '2' }])
  expect(() => invoke(selected, id => upgraded.find(id), permits, '', signal)).toThrow('未授权')
  expect(execute).toHaveBeenCalledTimes(1)
})

test('目录拒绝重名命令和重复能力', () => {
  const item = { declaration: help, source: 'system', permissions: [], version: '1', execute: () => '' }
  expect(() => new CommandCatalog([item, item])).toThrow('命令已注册')
  expect(() => new CommandCatalog([item, { ...item, declaration: { ...help, name: '/other' } }])).toThrow('能力已注册')
})
