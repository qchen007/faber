import { expect, test } from 'vitest'
import { scaffold } from '../tools/scaffold'
import { previewFiles } from '../tools/package'

test('最小插件草稿仅包含清单且不申请权限', () => {
  const files = previewFiles(scaffold('演示'))
  expect(Object.keys(files)).toEqual(['plugin.json'])
  expect(JSON.parse(files['plugin.json'])).toMatchObject({ name: '演示', permissions: [] })
})
