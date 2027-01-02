import { expect, test } from 'vitest'
import { dueSlot } from '@faber/automation'
import { protocolCommand } from '@faber/protocol'
import { createDesktopHost } from '@desktop/runtime/bootstrap/execution'
import type { Schedule } from '@faber/sdk'
import { fixture } from '../../fixtures/runtime'

const id = () => crypto.randomUUID()
const plan = (): Schedule => ({
  id: id(), name: '日报', command: '/skill create 日报', enabled: true,
  projectId: null, frequency: 'daily', time: '09:30', weekday: 2,
})

test('时刻遵循本机时间，区分每天、每周和工作日，不补跑过去的分钟', () => {
  const date = new Date(2026, 0, 3, 9, 30, 45)
  expect(dueSlot(plan(), date)).toBe('2026-01-03T09:30')
  expect(dueSlot({ ...plan(), frequency: 'weekdays' }, date)).toBeUndefined()
  expect(dueSlot({ ...plan(), frequency: 'weekly' }, date)).toBeUndefined()
  expect(dueSlot({ ...plan(), frequency: 'weekly', weekday: 6 }, date)).toBeDefined()
  date.setMinutes(31)
  expect(dueSlot(plan(), date)).toBeUndefined()
})

test('同一计划同一分钟只入队一次，重建宿主和暂停再开启也不重复运行', async () => {
  const { store, host, client } = fixture()
  const schedule = plan()
  await client.workspace({ type: 'saveSchedule', schedule })
  const at = (day: number) => (rule: Schedule) => dueSlot(rule, new Date(2026, 0, day, 9, 30))
  host.tick(at(1))
  host.tick(at(1))
  await new Promise(resolve => setImmediate(resolve))
  const reopened = createDesktopHost(store)
  reopened.tick(at(1))
  await client.workspace({ type: 'saveSchedule', schedule: { ...schedule, enabled: false } })
  reopened.tick(at(2))
  expect(await client.conversation(schedule.id)).toHaveLength(1)
  await client.workspace({ type: 'saveSchedule', schedule })
  reopened.tick(at(1))
  reopened.tick(at(2))
  await new Promise(resolve => setImmediate(resolve))
  const entries = await client.conversation(schedule.id)
  expect(entries.map(e => e.run.status)).toEqual(['completed', 'completed'])
  expect(entries[0]!.task.taskId).not.toBe(entries[1]!.task.taskId)
  const result = await client.workspace({ type: 'removeSchedule', id: schedule.id })
  expect(result.schedules).toEqual([])
  expect(result.drafts).toHaveLength(2)
  expect(await client.conversation(schedule.id)).toEqual(entries)
})

test('定时规则拒绝没有权限的命令、缺失参数、非法时间或注入的处理器', async () => {
  const { client } = fixture()
  for (const command of ['/plugin install a', '/skill create', '/version something']) {
    await expect(client.workspace({ type: 'saveSchedule', schedule: { ...plan(), command } }))
      .rejects.toMatchObject({ code: 'CONFLICT' })
  }
  for (const override of [{ time: '24:00' }, { weekday: 7 }, { handler: 'x' }, { command: 'hello' }]) {
    const change = { type: 'saveSchedule', schedule: { ...plan(), ...override } }
    expect(protocolCommand.safeParse({ type: 'workspace', change }).success).toBe(false)
  }
  expect((await client.workspace()).schedules).toEqual([])
})

test('项目可置顶并归档全部普通会话，定时任务不受影响且可取消归档', async () => {
  const { client, createProject } = fixture()
  const a = { id: id(), name: '工程' }
  const b = { id: id(), name: '设计' }
  createProject(a)
  createProject(b)
  const chatA = id(), other = id(), chatB = id()
  await client.workspace({ type: 'createChat', id: chatA, projectId: a.id })
  await client.workspace({ type: 'createChat', id: other, projectId: a.id })
  await client.workspace({ type: 'createChat', id: chatB, projectId: b.id })
  const schedule = { ...plan(), projectId: a.id }
  await client.workspace({ type: 'saveSchedule', schedule })
  const pinned = await client.workspace({ type: 'saveProject', project: { ...a, pinned: true } })
  expect(pinned.projects.map((p) => p.id)).toEqual([a.id, b.id])
  expect(pinned.projects[0]?.pinned).toBe(true)
  const archived = await client.workspace({ type: 'archiveProject', id: a.id, archived: true })
  expect(archived.chats.find((c) => c.id === chatA)?.archived).toBe(true)
  expect(archived.chats.find((c) => c.id === other)?.archived).toBe(true)
  expect(archived.chats.find((c) => c.id === chatB)?.archived).toBe(false)
  expect(archived.chats.find((c) => c.id === schedule.id)?.archived).toBe(false)
  const restored = await client.workspace({ type: 'archiveProject', id: a.id, archived: false })
  expect(restored.chats.find((c) => c.id === chatA)?.archived).toBe(false)
  await expect(
    client.workspace({ type: 'archiveProject', id: id(), archived: true }),
  ).rejects.toMatchObject({ code: 'CONFLICT' })
})

test('从项目移除分组后聊天与草稿保留，确认删除聊天才删除关联版本和事件', async () => {
  const { store, client, createProject } = fixture()
  const project = { id: id(), name: '工程' }
  const chat = id()
  createProject(project)
  await client.workspace({ type: 'createChat', id: chat, projectId: project.id })
  const { run } = await client.start('/plugin create 报表', chat)
  const { artifactId } = await client.read(run.runId)
  const renamed = await client.workspace({ type: 'updateChat', id: chat, title: '开发', pinned: true })
  expect(renamed.chats[0]).toMatchObject({ title: '开发', projectId: project.id, pinned: true })
  expect(await client.search('开发')).toEqual([chat])
  expect(await client.search('报表')).toEqual([chat])
  const removed = await client.workspace({ type: 'removeProject', id: project.id })
  expect(removed.chats[0]!.projectId).toBeNull()
  expect(removed.drafts).toHaveLength(1)
  const deleted = await client.workspace({ type: 'deleteChat', id: chat })
  expect(deleted.drafts).toHaveLength(0)
  expect(store.events(run.runId, 0)).toEqual([])
  await expect(client.revisions(artifactId!)).rejects.toMatchObject({ code: 'NOT_FOUND' })
})

test('超过最近 100 次运行仍能按会话打开首份草稿，工作区只返回版本摘要', async () => {
  const { client } = fixture()
  const first = await client.start('/skill create 早期报告')
  for (let i = 0; i < 100; i++) await client.start('/version')
  expect(await client.history()).toHaveLength(100)
  const result = await client.workspace()
  expect(result.chats).toHaveLength(101)
  expect(result.drafts).toHaveLength(1)
  expect(result.drafts[0]).not.toHaveProperty('content')
  const [entry] = await client.conversation(first.task.sessionId)
  expect(entry?.artifactId).toBe(result.drafts[0]?.artifactId)
})

test('删除仍在运行的聊天会被拒绝', async () => {
  const { client } = fixture({ suggestions: [], execute: () => new Promise<string>(() => {}) })
  const { task, run } = await client.start('/wait')
  await expect(client.workspace({ type: 'deleteChat', id: task.sessionId })).rejects.toMatchObject({ code: 'CONFLICT' })
  await client.cancel(run.runId)
  expect((await client.conversation(task.sessionId))[0]?.run.status).toBe('cancelled')
})
