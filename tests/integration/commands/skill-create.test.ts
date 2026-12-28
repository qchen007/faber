import { expect, test } from 'vitest'
import { parse } from 'yaml'
import { fixture } from '../../fixtures/runtime'

test('内置命令通过元技能生成可解析的草稿', async () => {
  const { client } = fixture()
  const { run } = await client.start('/skill create 周报: 示例')
  const result = await client.read(run.runId)
  expect(result.run.status).toBe('completed')
  expect(parse(result.run.text.split('---')[1]!)).toMatchObject({ name: '周报: 示例' })
})
