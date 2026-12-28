import { expect, test } from 'vitest'
import manifest from '../plugin.json'
import { pluginManifest } from '../tools/validate'

test('插件清单要求名称、版本及唯一的命令文件', () => {
  expect(pluginManifest.parse(manifest)).toEqual(manifest)
  expect(pluginManifest.safeParse({}).success).toBe(false)
  const commands = [...manifest.commands, ...manifest.commands]
  expect(pluginManifest.safeParse({ ...manifest, commands }).success).toBe(false)
})
