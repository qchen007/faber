import { test, expect, vi, onTestFinished } from 'vitest'
import { join } from 'node:path'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { ActionGate, type DispatchContext } from '@faber/actions'
import { applyPatch } from '@builtin/tools/workspace/apply-patch'
import { runCheck } from '@builtin/tools/workspace/run-check'
import { identify, snapshot } from '@builtin/tools/workspace/read-text'

async function fixture(code = 'const x = 1;\r\n') {
  const dir = mkdtempSync(join(tmpdir(), 'faber-edit-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'test.js')
  writeFileSync(path, code)
  const file = { path, identity: await identify(path), alias: 'A', selectionId: crypto.randomUUID() }
  const ctx: DispatchContext = {
    signal: new AbortController().signal,
    ready: async () => {},
    log: vi.fn(),
    deadlineAt: Date.now() + 5000,
    decide: async (c) => ({ ...c, choice: 'once' }),
  }
  const gate = new ActionGate(ctx)
  const before = (await snapshot(file)).version
  const patch = () =>
    applyPatch(
      gate,
      'r',
      'patch',
      file,
      before,
      { source: 'A', before: 'x = 1', after: 'x = 20' },
      ctx.signal,
      () => true,
    )
  const check = (version = before) => runCheck(gate, 'r', 'check', file, version, ctx.signal, () => true)
  return { file, patch, ctx, check }
}

test('T19 审批期间编辑不覆盖，另一文件成功不回滚', async () => {
  const ok = await fixture()
  await ok.patch()
  expect(readFileSync(ok.file.path, 'utf8')).toBe('const x = 20;\r\n')
  const f = await fixture()
  f.ctx.decide = async (c) => {
    writeFileSync(f.file.path, 'user edit')
    return { ...c, choice: 'once' }
  }
  await expect(f.patch()).rejects.toThrow('BASE_CHANGED')
  expect(readFileSync(f.file.path, 'utf8')).toBe('user edit')
  expect(readFileSync(ok.file.path, 'utf8')).toContain('20')
})
test('T20 写入与验证独立审批，解析不运行代码', async () => {
  const f = await fixture()
  const { version } = await f.patch()
  f.ctx.decide = async (c) => ({ ...c, choice: 'deny' })
  await expect(f.check(version)).rejects.toThrow('拒绝')
  expect(readFileSync(f.file.path, 'utf8')).toContain('20')
  expect((await (await fixture('throw Error("must not execute")')).check()).ok).toBe(true)
  expect((await (await fixture('const =')).check()).ok).toBe(false)
  const a = await fixture()
  expect(await a.check((await a.patch()).version)).toMatchObject({ ok: true })
})
