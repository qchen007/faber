import { test, expect, onTestFinished } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectRoot, listDirectory, previewFile } from '@builtin/tools/workspace/tree'
import { panelRequest } from '@faber/protocol'

test('目录浏览与预览使用相同的路径、目录身份和忽略规则', async () => {
  const base = await mkdtemp(join(tmpdir(), 'faber-panel-'))
  onTestFinished(() => rm(base, { recursive: true, force: true }))
  const project = join(base, 'project')
  await mkdir(join(project, 'docs'), { recursive: true })
  const root = await selectRoot(project)
  await writeFile(join(project, '.gitignore'), 'private/\ndocs/skip.ts\n')
  await mkdir(join(project, 'private'))
  await writeFile(join(project, 'docs', 'hello.md'), '# 你好')
  await writeFile(join(project, 'docs', 'skip.ts'), 'hidden')
  await writeFile(join(base, 'outside.txt'), 'outside')
  expect(await listDirectory(root, '')).toEqual([{ path: 'docs', directory: true }])
  expect(await listDirectory(root, 'docs')).toEqual([{ path: 'docs/hello.md', directory: false }])
  expect(await previewFile(root, 'docs/hello.md')).toEqual({ kind: 'text', content: '# 你好' })
  for (const path of ['docs/skip.ts', '../outside.txt', '.git/config', 'D:/secret.txt', '/etc/passwd']) {
    await expect(previewFile(root, path)).rejects.toThrow()
  }
  await expect(listDirectory(root, 'private')).rejects.toThrow()
  expect(
    panelRequest.safeParse({
      type: 'terminal',
      target: { kind: 'local', id: crypto.randomUUID() },
      command: 'anything',
    }).success,
  ).toBe(false)
})

test('预览拒绝指向项目目录外的硬链接', async (ctx) => {
  const base = await mkdtemp(join(tmpdir(), 'faber-preview-link-'))
  onTestFinished(() => rm(base, { recursive: true, force: true }))
  const project = join(base, 'project')
  await mkdir(project)
  const root = await selectRoot(project)
  await writeFile(join(base, 'outside.txt'), 'outside')
  try {
    await link(join(base, 'outside.txt'), join(project, 'link.txt'))
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip('系统禁止创建硬链接样本')
    throw cause
  }
  await expect(previewFile(root, 'link.txt')).rejects.toThrow()
})
