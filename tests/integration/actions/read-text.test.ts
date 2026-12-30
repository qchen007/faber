import { test, expect } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readText, identify, readInput } from '@builtin/tools/workspace/read-text'

test('T13 受限读取，换行和版本，拒绝路径、越界、替换与无效文本', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-read-'))
  try {
    const path = join(dir, 'a.txt')
    writeFileSync(path, 'a\r\nb\nc')
    const selection = async () => ({
      path,
      alias: 'A',
      selectionId: crypto.randomUUID(),
      identity: await identify(path),
    })
    const a = await selection()
    const args = readInput.parse({ source: 'A', lineCount: 2 })
    expect(await readText(a, args)).toMatchObject({ text: 'a\nb', nextLine: 3 })
    expect(await readText(a, { ...args, startLine: 3 })).toMatchObject({ text: 'c', eof: true })
    expect(readInput.safeParse({ ...args, path }).success).toBe(false)
    await expect(readText(a, { ...args, source: 'C' })).rejects.toThrow()
    renameSync(path, path + '.bak')
    writeFileSync(path, 'different')
    await expect(readText(a, args)).rejects.toThrow()
    writeFileSync(path, 'x'.repeat(16385))
    await expect(readText(await selection(), args)).rejects.toThrow('LINE_TOO_LONG')
    writeFileSync(path, Buffer.from([255, 254]))
    await expect(readText(await selection(), args)).rejects.toThrow('UTF-8')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
