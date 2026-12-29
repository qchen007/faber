import { expect, test } from 'vitest'
import { loadCommands } from '@desktop/runtime/bootstrap/commands'
import { createPolicy } from '@faber/actions'

test('仅启用元插件时注册一次创建命令', () => {
  const signal = new AbortController().signal
  const enabled = loadCommands('test', () => true)
  expect(enabled.suggestions.filter(item => item.name === '/plugin create')).toHaveLength(1)
  expect(enabled.execute('/plugin create 示例', signal)).toMatchObject({ kind: 'plugin', content: expect.stringContaining('"name": "示例"') })
  const disabled = loadCommands('test', () => true, false)
  expect(() => disabled.execute('/plugin create 示例', signal)).toThrow('没有找到')
  expect(disabled.execute('/help', signal)).not.toContain('/plugin create')
})

test('未授权来源不能通过帮助、补全或直接调用访问元插件', () => {
  const commands = loadCommands('test', createPolicy(new Map([['system', []]])))
  const signal = new AbortController().signal
  expect(commands.suggestions.map(item => item.name)).toEqual(['/help', '/version'])
  expect(commands.execute('/help', signal)).not.toContain('/plugin create')
  expect(() => commands.execute('/plugin create 示例', signal)).toThrow('未授权')
})
