import { expectsName, isScheduleOption, splitCommand } from '@desktop/renderer/shared/commands'
import { projectContents, workspaceView } from '@desktop/renderer/state/workspace'
import type { Chat, DraftSummary, Workspace } from '@faber/sdk'
import { expect, test } from 'vitest'

function chat(id: string, updatedAt: number, options?: Partial<Chat>): Chat {
  return { id, title: id, updatedAt, projectId: 'p', pinned: false, archived: false, ...options }
}

test('工作区保留侧栏顺序，恢复最近普通聊天，项目文件包含归档和计划产物', () => {
  const chats = [
    chat('pin', 1, { pinned: true }),
    chat('plan', 5),
    chat('archive', 4, { archived: true }),
    chat('other', 3, { projectId: null }),
    chat('local', 2),
  ]
  const data: Workspace = {
    chats,
    projects: [{ id: 'p', name: '测试' }],
    schedules: [
      {
        id: 'plan',
        projectId: 'p',
        enabled: true,
        name: '周报',
        command: '/help',
        frequency: 'daily',
        weekday: 1,
        time: '08:00',
      },
    ],
    drafts: chats.map(
      ({ id }): DraftSummary => ({
        sessionId: id,
        kind: 'skill',
        artifactId: id,
        version: 1,
        input: id,
        createdAt: 0,
      }),
    ),
  }
  const view = workspaceView(data)
  expect(view.visible.map((c) => c.id)).toEqual(['pin', 'other', 'local'])
  expect(view.latest?.id).toBe('other')
  expect(view.archived.map((c) => c.id)).toEqual(['archive'])
  const project = projectContents(view, 'p')
  expect(project.chats.map((c) => c.id)).toEqual(['pin', 'local'])
  expect(project.files.map((d) => d.sessionId)).toEqual(['pin', 'plan', 'archive', 'local'])
  const removed = workspaceView({ ...data, schedules: [] })
  expect(removed.latest?.id).toBe('plan')
  expect(removed.visible.map((c) => c.id)).toContain('plan')
})

test('聊天与计划表单共用名称参数规则，未知命令不会按后缀推断', () => {
  for (const name of ['/skill create', '/plugin create']) {
    expect(expectsName(name)).toBe(true)
    expect(isScheduleOption(name)).toBe(true)
    expect(splitCommand(`${name} 产品 周报`)).toEqual({ name, argument: '产品 周报' })
  }
  expect(expectsName('/other create')).toBe(false)
  expect(isScheduleOption('/other create')).toBe(false)
  expect(splitCommand('/version')).toEqual({ name: '/version', argument: '' })
  expect(isScheduleOption('/help')).toBe(true)
})
