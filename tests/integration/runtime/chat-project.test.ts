import { expect, test } from 'vitest'
import { fixture } from '../../fixtures/runtime'
test('首条消息和项目归属一起保存，重复请求不能换项目，失败不留下空聊天', async () => {
  const { client, createProject } = fixture()
  const project = { name: '草稿项目', id: crypto.randomUUID(), pinned: false }
  await expect(client.workspace({ type: 'saveProject', project })).rejects.toThrow(/文件夹/)
  createProject(project)
  const result = await client.workspace({ type: 'saveProject', project: { ...project, name: '新名称' } })
  expect(result.projects).toMatchObject([{ id: project.id, name: '新名称' }])
  expect(result.chats).toHaveLength(0)
  const session = crypto.randomUUID(),
    request = crypto.randomUUID()
  const send = (id: string) => client.start('/version', session, request, { initialProjectId: id })
  await expect(send(crypto.randomUUID())).rejects.toThrow()
  expect((await client.workspace()).chats).toHaveLength(0)
  const entry = await send(project.id)
  expect((await send(project.id)).task.taskId).toBe(entry.task.taskId)
  await expect(send(crypto.randomUUID())).rejects.toThrow()
  await expect(
    client.start('/help', session, crypto.randomUUID(), { initialProjectId: project.id }),
  ).rejects.toThrow()
  expect((await client.workspace()).chats).toMatchObject([{ id: session, projectId: project.id }])
})
