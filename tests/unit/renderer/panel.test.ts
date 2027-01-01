import { projectSteps } from '@desktop/renderer/shared/execution/projection'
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

test('时间线聚合相邻阶段，保留审批边界和顺序', () => {
  const step = (sequence: number, detail: string, turn = 1, approvalId?: string): RunEvent => ({
    sequence,
    runId: 'r',
    status: 'running',
    updatedAt: sequence,
    progress: { phase: 'tools', controlVersion: 0, turn, tokens: 1, tools: 2, detail, approvalId },
  })
  const groups = projectSteps([
    step(1, '搜索'),
    step(2, '搜索'),
    step(3, '读取'),
    step(4, '授权', 1, 'ask'),
    step(5, '读取'),
    step(6, '读取', 2),
  ])
  expect(groups.map((g) => g.records.map((r) => r.sequence))).toEqual([[1, 3], [4], [5], [6]])
  expect(groups[1]?.title).toBe('权限审批')
})
