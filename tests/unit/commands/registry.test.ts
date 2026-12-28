import { expect, test } from 'vitest'
import { createRegistry } from '@faber/commands'
import { resolveCommand } from '@faber/commands'
import { help } from '@builtin/commands/system/help'

test('保留命令不能被覆盖', () => {
  expect(() => createRegistry([help, help])).toThrow('命令已注册')
})

test('优先匹配最长的完整子命令', () => {
  const registry = createRegistry([help, { ...help, name: '/help list' }])
  const match = resolveCommand(registry, '  /help   list  foo  bar ')
  expect(match?.spec.name).toBe('/help list')
  expect(match?.argument).toBe('foo bar')
  expect(resolveCommand(registry, '/helper')).toBeUndefined()
})
