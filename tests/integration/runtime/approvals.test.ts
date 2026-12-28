import { expect, test } from 'vitest'
import { fixture } from '../../fixtures/runtime'

test('未开放的安装命令会被拒绝，取消不能覆盖终态', async () => {
  const { client } = fixture()
  const { run } = await client.start('/plugin install demo')
  const { run: result } = await client.read(run.runId)
  expect(result.status).toBe('failed')
  expect((await client.cancel(run.runId)).run).toEqual(result)
})
