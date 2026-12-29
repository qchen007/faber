import { expect, test } from 'vitest'
import { desktopCommands } from '@desktop/runtime/bootstrap/commands'
import { suggest } from '@desktop/renderer/features/tasks/composer/commands/suggest'

test('用户只能补全已注册的命令，不暴露开发者 CLI', () => {
  const { suggestions } = desktopCommands()
  expect(suggest('/', suggestions).map(item => item.name)).toEqual([
    '/help', '/version', '/skill create', '/plugin create',
  ])
  expect(suggest('/init', suggestions)).toEqual([])
})
