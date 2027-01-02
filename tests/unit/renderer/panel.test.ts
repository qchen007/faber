import {
  elapsed,
  groupLabel,
  projectSteps,
  projectTimeline,
  summarize,
  timelineLabel,
} from '@desktop/renderer/shared/execution/projection'
import {
  initialLayout,
  navigateWeb,
  openResource,
  removeResource,
  resource,
  webAddress,
} from '@desktop/renderer/shared/panel/resources'
import type { RunEvent } from '@faber/sdk'
import { expect, test } from 'vitest'

test('网址导航更新资源身份并保留历史，重新点击相同链接只激活已有标签', () => {
  const a = 'https://site.test/a',
    b = 'https://site.test/b'
  const first = openResource(initialLayout(), { kind: 'web', url: a })
  const next = navigateWeb(first, first.active, [a, b], 1)
  const again = openResource(next, { kind: 'web', url: b })
  expect(again.tabs).toHaveLength(1)
  expect(again.tabs[0]?.item).toMatchObject({ url: b, history: [a, b], position: 1 })
  expect(navigateWeb(next, next.active, ['file:///etc/passwd'], 0)).toEqual(next)
})

test('文件身份按路径复用，行号只影响定位；临时标签可替换和保留', () => {
  const file = (path: string, line?: number) => ({ kind: 'file' as const, path, line })
  const pinned = openResource(initialLayout(), file('src/a.ts', 5))
  const one = openResource(pinned, file('docs/b.md'), true)
  const two = openResource(one, file('src/c.ts'), true)
  expect(two.tabs.map((t) => t.id)).toEqual(['file:src/a.ts', 'file:src/c.ts'])
  const kept = openResource(two, file('src/c.ts'))
  const result = openResource(openResource(kept, file('other/a.ts'), true), file('src/a.ts', 9))
  expect(result.tabs).toHaveLength(3)
  expect(result.tabs[0]?.item).toEqual(file('src/a.ts', 9))
  expect(result.tabs[1]?.temporary).toBe(false)
  expect(removeResource(pinned, pinned.active).visible).toBe(false)
  expect(removeResource(result, result.active).active).toBe('file:src/c.ts')
})
test('解析文档相对路径、Windows 绝对路径和行列，拒绝解析到目录外', () => {
  expect(resource('../src/b.ts:42:3', 'docs/x.md')).toMatchObject({
    kind: 'file',
    path: 'src/b.ts',
    line: 42,
  })
  expect(resource('D:\\work\\src\\b.ts#L9', 'docs/x.md', 'D:\\work')).toMatchObject({
    kind: 'file',
    path: 'src/b.ts',
    line: 9,
  })
  expect(resource('D:/work2/b.ts', '', 'D:/work')).toBeUndefined()
  expect(resource('%2e%2e/test.ts')).toBeUndefined()
  expect(resource('docs/../../test.ts')).toBeUndefined()
  for (const blocked of [
    'javascript:alert(1)',
    'data:text/html,foo',
    'https://user:secret@site.test/',
    'file:///C:/orders',
    '//site',
    '\\\\share\\file.ts',
  ]) {
    expect(resource(blocked), blocked).toBeUndefined()
  }
  expect(webAddress('localhost:5173/orders')).toBe('http://localhost:5173/orders')
})

const step = (sequence: number, detail: string, turn = 1, approvalId?: string): RunEvent => ({
  sequence,
  runId: 'r',
  status: 'running',
  updatedAt: sequence,
  progress: { phase: 'tools', controlVersion: 0, turn, tokens: 1, tools: 2, detail, approvalId },
})
test('旧时间线只保留完成的操作，合并重复快照并保留审批与轮次边界', () => {
  const steps = projectSteps([
    step(1, '已完成 · 工作区 · search'),
    step(2, '已完成 · 工作区 · search'),
    step(3, '读取 README.md · 1–12'),
    step(4, '授权', 1, 'ask'),
    step(5, '读取 README.md · 1–12'),
    step(6, '读取 README.md · 1–12', 2),
    step(7, '已完成 · 工作区 · read', 2),
    step(8, '准备第 3 轮请求', 3),
    step(9, '已核准 · 调用模型', 3),
    step(10, '已整理证据', 3),
  ])
  expect(steps.map((s) => s.key)).toEqual([1, 3, 5, 6])
  expect(summarize(steps).text).toBe('已阅读 README.md')
})

test('检查按当前写入和路径判断，旧检查不会替新版本背书', () => {
  const check = (
    key: number,
    path: string,
    result: 'passed' | 'failed',
    changeId: string | null,
  ): RunEvent => ({
    ...step(key, '检查'),
    activity: { kind: 'check', path, tests: 1, duration: 12, result, changeId },
  })
  const events: RunEvent[] = [
    check(1, 'a.ts', 'passed', null),
    {
      ...step(2, '已修改'),
      activity: {
        kind: 'change',
        changeId: 'new',
        files: [{ path: 'a.ts', lines: { added: 1, removed: 1 } }],
      },
    },
  ]
  expect(summarize(projectSteps(events)).text).toContain('修改后未复测')
  events.push(check(3, 'a.ts', 'failed', 'new'), check(4, 'b.ts', 'passed', 'new'))
  expect(summarize(projectSteps(events)).failed?.key).toBe(3)
  events.push(check(5, 'a.ts', 'passed', 'new'))
  expect(summarize(projectSteps(events))).toEqual({ text: '已修改 1 个文件 · 检查通过', failed: undefined })
})

test('没有真实步骤时不堆叠模型状态，耗时截至首次终态', () => {
  const events: RunEvent[] = [
    step(1, '等待执行'),
    step(2, '处理工具请求'),
    { ...step(3, '已生成回答'), status: 'completed', updatedAt: 8001 },
    { ...step(4, '已核对'), status: 'completed', updatedAt: 90001 },
  ]
  expect(projectSteps(events)).toEqual([])
  expect(elapsed(events)).toBe('8 秒')
  expect(elapsed([step(1, '等待执行')], 5001)).toBe('5 秒')
})

test('折叠组标题按运行终态显示，运行中不显示', () => {
  expect(timelineLabel('completed', '8 秒')).toBe('已完成 · 用时 8 秒')
  expect(timelineLabel('completed')).toBe('已完成')
  expect(timelineLabel('failed', '3 秒')).toBe('执行失败 · 用时 3 秒')
  expect(timelineLabel('cancelled')).toBe('已取消')
  expect(timelineLabel('interrupted')).toBe('已中断')
  expect(timelineLabel('running', '8 秒')).toBeUndefined()
  expect(timelineLabel('queued')).toBeUndefined()
})

test('中间回复分隔工具组，同一路径的实际读取、审批与推理轮次均保留', () => {
  const read = { kind: 'read' as const, path: 'main.ts', start: 1, end: 2 }
  const first = step(6, '等待审批 · 检查', 2, 'approval')
  const approved = step(7, '已核准 · 检查', 2)
  const { blocks } = projectTimeline([
    {
      ...step(1, '模型响应'),
      modelOutput: { text: '准备检查', reasoned: true, reasoning: '先确认需要检查的内容' },
    },
    {
      ...step(2, '搜索'),
      activity: { kind: 'search', target: 'add', count: 0, offset: 0, more: false, matches: [] },
    },
    { ...step(3, '读取'), activity: read },
    { ...step(4, '再次读取'), activity: read },
    { ...step(5, '模型响应', 2), modelOutput: { text: '已检查实现', reasoned: false } },
    { ...first, progress: first.progress && { ...first.progress, callId: 'check' } },
    { ...approved, progress: approved.progress && { ...approved.progress, callId: 'check' } },
    step(8, '检查 main.ts · passed', 2),
    { ...step(9, '模型响应', 3), modelOutput: { text: '', reasoned: true, reasoning: '确认检查结论' } },
  ])
  expect(blocks.map((b) => b.kind)).toEqual([
    'message',
    'reasoning',
    'tools',
    'message',
    'approval',
    'tools',
    'reasoning',
  ])
  const group = blocks[2]
  expect(group?.kind === 'tools' && groupLabel(group.steps)).toBe('搜索代码，读取文件 2 次')
  expect(blocks[1]).toMatchObject({ turns: [{ turn: 1, text: '先确认需要检查的内容' }] })
  expect(blocks[6]).toMatchObject({ turns: [{ turn: 3, text: '确认检查结论' }] })
  expect(blocks[4]).toMatchObject({ title: '检查' })
})

test('单次操作不显示次数，超过一次才显示数量', () => {
  const read = (key: number) => ({
    ...step(key, '读取'),
    activity: { kind: 'read' as const, path: 'a.ts', start: 1, end: 2 },
  })
  const command = step(2, '执行命令')
  expect(groupLabel(projectSteps([read(1)]))).toBe('读取文件')
  expect(groupLabel(projectSteps([read(1), read(2)]))).toBe('读取文件 2 次')
  expect(
    groupLabel(projectSteps([{ ...command, activity: { kind: 'command', exitCode: 0, duration: 5 } }])),
  ).toBe('执行命令 · 成功')
})

test('空推理不生成深度思考区块，条数与模型返回的正文一致', () => {
  const events: RunEvent[] = [
    { ...step(1, '模型响应'), modelOutput: { text: '', reasoned: true } },
    { ...step(2, '模型响应', 2), modelOutput: { text: '', reasoned: true, reasoning: '第一段思考' } },
    { ...step(3, '模型响应', 3), modelOutput: { text: '', reasoned: true, reasoning: '第二段思考' } },
  ]
  expect(projectTimeline(events).blocks).toMatchObject([
    {
      kind: 'reasoning',
      turns: [
        { turn: 2, text: '第一段思考' },
        { turn: 3, text: '第二段思考' },
      ],
    },
  ])
  const only = [{ ...step(1, '模型响应'), modelOutput: { text: '', reasoned: true } }]
  expect(projectTimeline(only).blocks).toEqual([])
})

test('关闭深度思考显示时不生成推理区块，仅含推理的运行不显示任何区块', () => {
  const events: RunEvent[] = [
    { ...step(1, '模型响应'), modelOutput: { text: '', reasoned: true, reasoning: '隐藏的思考' } },
    step(2, '检查 main.ts · passed', 2),
  ]
  expect(projectTimeline(events, false).blocks.map((b) => b.kind)).toEqual(['tools'])
  const only: RunEvent[] = [
    { ...step(1, '模型响应'), modelOutput: { text: '', reasoned: true, reasoning: '只有思考' } },
  ]
  expect(projectTimeline(only, false).blocks).toEqual([])
  expect(projectTimeline(only).blocks).toMatchObject([
    { kind: 'reasoning', turns: [{ turn: 1, text: '只有思考' }] },
  ])
})
