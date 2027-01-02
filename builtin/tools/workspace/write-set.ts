import { join, dirname } from 'node:path'
import { open, rename, unlink } from 'node:fs/promises'
import { ActionError, UnknownEffect, fingerprint, type ActionGate } from '@faber/actions'
import type { WorkspaceRoot, ChangeSet, ChangeFile, Comparison } from '@faber/runtime/domain'
import { disk } from './tree'

export async function compare(root: WorkspaceRoot, change: ChangeSet): Promise<Comparison[]> {
  return Promise.all(
    change.files.map(async (file) => {
      try {
        const value = await disk(root, file.path)
        const hash = value?.hash ?? null
        const state =
          hash === file.beforeHash && (value?.identity ?? null) === file.beforeIdentity
            ? 'base'
            : hash === file.afterHash
              ? 'written'
              : 'conflict'
        return {
          path: file.path,
          state,
          text: state === 'conflict' ? (value?.text ?? null) : null,
        } as Comparison
      } catch {
        return { path: file.path, state: 'unavailable' as const, text: null }
      }
    }),
  )
}

async function write(root: WorkspaceRoot, f: ChangeFile, signal: AbortSignal) {
  const target = join(root.path, f.path)
  const original = await disk(root, f.path)
  if ((original?.hash ?? null) !== f.beforeHash || (original?.identity ?? null) !== f.beforeIdentity)
    throw new ActionError('文件已变化，停止写入。')
  const temp = join(dirname(target), '.faber-' + crypto.randomUUID() + '.tmp')
  let started = false,
    staged = false
  try {
    signal.throwIfAborted()
    if (f.after === null) {
      if (f.before === null) throw new ActionError('无效的撤销操作。')
      started = true
      await unlink(target)
    } else {
      const creating = f.before === null
      const fd = await open(creating ? target : temp, 'wx', original ? original.mode & 0o777 : 0o600)
      started = creating
      staged = !creating
      try {
        await fd.writeFile(f.after, { signal })
        await fd.sync()
      } finally {
        await fd.close()
      }
      if (!creating) {
        if ((await disk(root, f.path))?.identity !== f.beforeIdentity) throw new ActionError('目标已变化。')
        signal.throwIfAborted()
        started = true
        await rename(temp, target)
        staged = false
      }
    }
    const hash = (await disk(root, f.path))?.hash ?? null
    if (hash !== f.afterHash) throw new Error()
    return hash ?? 'removed'
  } catch (e) {
    if (started) throw new UnknownEffect('结果未知，请核对磁盘。')
    throw e instanceof ActionError ? e : new ActionError('写入前检查失败。')
  } finally {
    if (staged) await unlink(temp).catch(() => {})
  }
}

const writing = new Set<string>()
export async function applySet(
  root: WorkspaceRoot,
  change: ChangeSet,
  gate: ActionGate,
  runId: string,
  signal: AbortSignal,
  enabled: () => boolean,
  report: (items: Comparison[]) => void,
  written?: (file: ChangeFile) => void,
) {
  if (writing.has(root.identity)) throw new ActionError('目录正在写入。')
  writing.add(root.identity)
  try {
    const preflight = await compare(root, change)
    report(preflight)
    if (preflight.some((f) => f.state !== 'base')) throw new ActionError('基线冲突，未写入任何文件。')
    for (const [index, file] of change.files.entries()) {
      const full = join(root.path, file.path)
      const target = fingerprint(process.platform === 'win32' ? full.toLowerCase() : full)
      const material = fingerprint(JSON.stringify([change.changeId, change.digest, file]))
      await gate.invoke({
        key: change.changeId + '-file-' + index,
        scope: {
          subject: runId,
          capability: 'project-write',
          effect: 'write',
          version: '1',
          target,
          purpose: 'apply',
          material,
        },
        title: '写回 · ' + file.path,
        detail: full,
        payload: material,
        authority: () => ({
          enabled: enabled(),
          version: '1',
          ceiling: ['write'],
          resources: [target],
          isolated: true,
        }),
        perform: async () => {
          const checked = await compare(root, change)
          if (checked.some((f, i) => f.state !== (i < index ? 'written' : 'base'))) {
            report(checked)
            throw new ActionError('文件已变化，停止后续写入。')
          }
          return write(root, file, signal)
        },
        evidence: (r) => r,
      })
      written?.(file)
    }
    const final = await compare(root, change)
    report(final)
    if (final.some((r) => r.state !== 'written')) throw new ActionError('写入后目录已变化，请核对。')
  } finally {
    writing.delete(root.identity)
  }
}
