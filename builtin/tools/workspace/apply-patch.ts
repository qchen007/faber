import { open } from 'node:fs/promises'
import { ActionError, UnknownEffect, fingerprint, type ActionGate } from '@faber/actions'
import { identify, maxFileBytes, snapshot, type SelectedSource } from './read-text'
import { z } from 'zod'

export const patchInput = z.strictObject({
  source: z.string().regex(/^[A-H]$/),
  before: z.string().min(1).max(3000),
  after: z.string().max(3000),
})
const locks = new Set<string>()

export async function applyPatch(
  gate: ActionGate,
  runId: string,
  key: string,
  file: SelectedSource,
  base: string,
  change: z.infer<typeof patchInput>,
  signal: AbortSignal,
  enabled: () => boolean,
) {
  const { before, after, source } = patchInput.parse(change)
  if (file.alias !== source || before === after || /[\0\r]/.test(before + after))
    throw new ActionError('无效的替换范围。')
  const original = await snapshot(file)
  const start = original.text.indexOf(before)
  if (original.version !== base || start < 0 || original.text.lastIndexOf(before) !== start)
    throw new ActionError('BASE_CHANGED_OR_AMBIGUOUS')
  const updated = original.text.slice(0, start) + after + original.text.slice(start + before.length)
  const encoded = Buffer.from((original.bom ? '\uFEFF' : '') + updated.replaceAll('\n', original.newline))
  if (encoded.length > maxFileBytes || original.mixed || Buffer.from(after).toString() !== after)
    throw new ActionError('混合换行、无效字符或文件过大。')
  const digest = fingerprint(encoded)
  const target = fingerprint(process.platform === 'win32' ? file.path.toLowerCase() : file.path)
  return gate.invoke({
    key,
    scope: {
      subject: runId,
      capability: 'workspace_applyPatch',
      version: '1',
      effect: 'write',
      purpose: 'replace',
      material: digest,
      target,
    },
    payload: JSON.stringify([file.selectionId, base, start, before, after, digest]),
    title: '允许修改已选文件 ' + source + '？',
    detail:
      file.path +
      '\n第 ' +
      original.text.slice(0, start).split('\n').length +
      ' 行起，替换一个匹配项。\n移除 ' +
      JSON.stringify(before) +
      '\n替换为 ' +
      JSON.stringify(after) +
      '\n原版本 ' +
      base.slice(0, 12),
    authority: () => ({
      version: '1',
      enabled: enabled(),
      isolated: true,
      resources: [target],
      ceiling: ['write'],
    }),
    perform: async () => {
      if (locks.has(target)) throw new ActionError('文件正在写入。')
      locks.add(target)
      let started = false
      try {
        if ((await identify(file.path)) !== file.identity) throw new ActionError('BASE_CHANGED')
        const fd = await open(file.path, 'r+')
        try {
          const stat = await fd.stat({ bigint: true })
          if (
            stat.nlink !== 1n ||
            [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/') !== file.identity
          )
            throw new ActionError('BASE_CHANGED')
          const check = Buffer.alloc(Number(stat.size))
          if (
            (await fd.read(check, 0, check.length, 0)).bytesRead !== check.length ||
            fingerprint(check) !== base ||
            (await identify(file.path)) !== file.identity ||
            !enabled()
          )
            throw new ActionError('BASE_CHANGED')
          signal.throwIfAborted()
          started = true
          await fd.writeFile(encoded, { signal })
          await fd.truncate(encoded.length)
          await fd.sync()
        } finally {
          await fd.close()
        }
        const identity = await identify(file.path)
        const actual = await snapshot({ ...file, identity })
        if (actual.version !== digest) throw new UnknownEffect('写入结果待核对。')
        file.identity = identity
        return { source, version: digest }
      } catch (error) {
        if (started) throw new UnknownEffect('文件可能已变更，请核对实际内容。')
        throw error instanceof ActionError ? error : new ActionError('写入前检查失败。')
      } finally {
        locks.delete(target)
      }
    },
    evidence: (r) => r.version,
  })
}
