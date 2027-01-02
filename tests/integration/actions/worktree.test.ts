import { expect, test, onTestFinished, vi } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  linkSync,
  mkdirSync,
  symlinkSync,
  renameSync,
  existsSync,
} from 'node:fs'
import { ActionGate } from '@faber/actions'
import { capture, disk, safePath, selectRoot } from '@builtin/tools/workspace/tree'
import { WorkspaceFiles } from '@builtin/tools/workspace/files'
import { applySet, compare } from '@builtin/tools/workspace/write-set'
import { protocolCommand } from '@faber/protocol'

async function setup() {
  const temp = mkdtempSync(join(tmpdir(), 'faber-root-'))
  onTestFinished(() => rmSync(temp, { recursive: true, force: true, maxRetries: 3 }))
  const path = join(temp, 'work')
  mkdirSync(path)
  const write = (name: string, body: string) => writeFileSync(join(path, name), body)
  write('a.ts', '\uFEFF// user\r\nconst x=1\r\n')
  write('b.ts', 'const y=2')
  const root = await selectRoot(path)
  const signal = new AbortController().signal
  const tree = async () => new WorkspaceFiles(root, await capture(root, signal))
  return { root, tree, signal, path, write }
}
test('W1 公开协议不能提供根路径、批准或写入内容', () => {
  const id = crypto.randomUUID()
  for (const cmd of [
    {
      type: 'bindDirectory',
      projectId: id,
      root: { path: process.cwd(), name: 'a', identity: 'a'.repeat(64), branch: 'main' },
    },
    { type: 'applyChangeSet', changeId: id, taskId: id, requestId: id, fromRunId: id, approved: true },
    {
      type: 'start',
      sessionId: id,
      input: 'a',
      requestId: id,
      options: {
        mode: 'coding',
        bindingId: id,
        generation: 1,
        intent: 'edit',
        acceptance: '',
        modelId: id,
        root: 'D:/',
      },
    },
  ]) {
    expect(protocolCommand.safeParse(cmd).success).toBe(false)
  }
})

test('W1/W2 拒绝路径别名、隐藏文件与忽略项，目录被替换后不能继续使用', async () => {
  const { root, tree, write, path, signal } = await setup()
  for (const p of [
    '.env',
    '../test',
    'sub/.git/HEAD',
    'C:/x',
    'foo\\x',
    'a.ts:tag',
    'a.ts.',
    'aux.js',
    'temp /a',
    'node_modules/a.js',
    'secret.key',
    'access-token.json',
  ])
    expect(safePath(p), p).toBe(false)
  write('.gitignore', 'ignored.txt\n')
  write('.env', 'password')
  write('ignored.txt', 'password')

  mkdirSync(join(path, 'nested'))
  write('nested/.gitignore', '*.bin')
  write('nested/private.bin', 'not allowed')

  expect([...(await tree()).files.keys()].sort()).toEqual(['a.ts', 'b.ts'])
  for (const p of ['ignored.txt', 'nested/test.bin', 'A.ts']) await expect(disk(root, p)).rejects.toThrow()
  renameSync(path, path + '-moved')
  mkdirSync(path)
  await expect(capture(root, signal)).rejects.toThrow()
})

test('W1/W2 排除目录联接与存在多个硬链接的文件', async (ctx) => {
  const { root, tree, write, path } = await setup()
  write('private.txt', 'not allowed')
  mkdirSync(join(path, 'nested'))
  try {
    linkSync(join(path, 'private.txt'), join(path, 'other.txt'))
    symlinkSync(join(path, 'nested'), join(path, 'symlink'), 'junction')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM')
      return ctx.skip('当前文件系统禁止创建链接，需要在支持链接的环境运行')
    throw error
  }
  expect([...(await tree()).files.keys()].sort()).toEqual(['a.ts', 'b.ts'])
  for (const p of ['symlink/z.ts', 'other.txt']) await expect(disk(root, p)).rejects.toThrow()
})

test('W3 多次编辑基于已读版本，失败的批次不污染快照，原目录保留 BOM 和用户修改', async () => {
  const { tree, path } = await setup()
  const c = await tree()
  const edit = { path: 'a.ts', before: 'x=1', after: 'x=3' }
  await expect(c.prepare({ edits: [edit] })).rejects.toThrow('READ')
  c.read({ path: 'a.ts', start: 1, count: 10 })
  await expect(c.prepare({ edits: [edit, edit] })).rejects.toThrow('OVERLAPPING')
  await expect(c.prepare({ edits: [edit, { ...edit, path: 'b.ts' }] })).rejects.toThrow()
  expect(c.files.get('a.ts')).toContain('x=1')
  const first = await c.prepare({ edits: [edit] })
  const second = await c.prepare({
    edits: [
      { ...edit, after: 'x=4' },
      { path: 'new.ts', before: '', after: 'data', create: true },
    ],
  })
  expect(first.files[0]?.after).toContain('x=3')
  expect(second.files[0]?.after).toBe('\uFEFF// user\r\nconst x=4\r\n')
  expect(second.files[0]?.before).toBe(readFileSync(join(path, 'a.ts'), 'utf8'))
  expect(existsSync(join(path, 'new.ts'))).toBe(false)
})

test('读取返回总行数与续读指针，超长行裁剪而不报错', async () => {
  const { tree, write } = await setup()
  write('lines.txt', 'a\nb\nc\nd')
  write('many.txt', Array.from({ length: 100 }, (_, i) => String(i).padStart(4, '0') + 'x'.repeat(996)).join('\n'))
  write('long.ts', 'x'.repeat(20000) + '\nnext')
  const c = await tree()
  const first = c.read({ path: 'lines.txt', start: 1, count: 2 })
  expect(first).toMatchObject({
    start: 1,
    end: 2,
    text: 'a\nb',
    totalLines: 4,
    eof: false,
    truncated: true,
    nextLine: 3,
  })
  const rest = c.read({ path: 'lines.txt', start: first.nextLine!, count: 2 })
  expect(rest).toMatchObject({ start: 3, end: 4, text: 'c\nd', eof: true, truncated: false })
  expect(rest.nextLine).toBeUndefined()

  const capped = c.read({ path: 'many.txt', start: 1, count: 200 })
  expect(capped.end).toBeLessThan(80)
  expect(capped).toMatchObject({ totalLines: 100, eof: false, truncated: true, nextLine: capped.end + 1 })
  expect(capped.text.split('\n')).toHaveLength(capped.end)
  expect(capped.text.split('\n').every((line) => line.length === 1000)).toBe(true)

  const clipped = c.read({ path: 'long.ts', start: 1, count: 1 })
  expect(clipped).toMatchObject({ start: 1, end: 1, totalLines: 2, eof: false, truncated: true, nextLine: 2 })
  expect(clipped.text).toContain('已截断')
  expect(Buffer.byteLength(clipped.text)).toBeLessThanOrEqual(16000)
  expect(c.read({ path: 'long.ts', start: 2, count: 1 })).toMatchObject({ text: 'next', eof: true, truncated: false })
})

test.each(['before', 'during', 'partial', 'after'])('W5 冲突检测与逐文件回执 %s', async (at) => {
  const { root, tree, path, write, signal } = await setup()
  const candidate = await tree()
  const edits = ['a.ts', 'b.ts'].map((path, i) => ({
    path,
    before: candidate.read({ path, start: 2 - i, count: 1 }).text,
    after: 'changed',
  }))
  const change = await candidate.prepare({ edits })
  let approvals = 0
  const log = vi.fn()
  const gate = new ActionGate({
    signal,
    deadlineAt: Date.now() + 5000,
    ready: async () => {},
    log,
    decide: async (c) => {
      approvals++
      if (at === 'during' && approvals === 1) write('b.ts', 'user')
      return { ...c, choice: at === 'partial' && approvals === 2 ? 'deny' : 'once' }
    },
  })
  if (at === 'before') write('b.ts', 'user')
  const apply = applySet(root, change, gate, 'r', signal, () => true, vi.fn())
  if (at === 'after') {
    await apply
    write('a.ts', 'manual')
    expect((await compare(root, change))[0]?.state).toBe('conflict')
    return
  }
  await expect(apply).rejects.toThrow()
  const read = (s: string) => readFileSync(join(path, s), 'utf8')
  if (at === 'partial') {
    expect(read('a.ts')).toContain('changed')
    expect(read('b.ts')).toBe('const y=2')
    expect(log.mock.calls.filter(([a]) => a.state === 'succeeded')).toHaveLength(1)
  } else {
    expect(read('a.ts')).toContain('x=1')
    expect(read('b.ts')).toBe('user')
    if (at === 'before') expect(approvals).toBe(0)
  }
})
