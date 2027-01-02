import { verifyRoot, safePath } from '../workspace/tree'
import type { WorkspaceRoot } from '@faber/runtime/domain'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { ActionError, fingerprint, UnknownEffect, type ActionGate } from '@faber/actions'
import type { Revision } from '@faber/artifacts'

export async function exportRevision(
  gate: ActionGate,
  runId: string,
  revision: Revision,
  selected: string,
  signal: AbortSignal,
  enabled = () => true,
  root?: WorkspaceRoot,
) {
  if (!selected) throw new ActionError('已取消选择目标。')
  const parent = await realpath(dirname(selected))
  const target = join(parent, basename(selected))
  if (root) {
    await verifyRoot(root)
    if (!safePath(relative(root.path, target).replaceAll('\\', '/')))
      throw new ActionError('导出到项目外需要完全权限。')
  }
  const identity = await lstat(parent, { bigint: true })
  if (!identity.isDirectory() || relative(target, selected) !== '' || /[:\x00-\x1f]/.test(basename(selected)))
    throw new ActionError('请选择普通目录中的新文件。')
  const digest = fingerprint(revision.content)
  const scope = {
    subject: runId,
    capability: root ? 'project-export' : 'artifacts.export',
    version: '1',
    effect: 'write' as const,
    target: fingerprint(process.platform === 'win32' ? target.toLowerCase() : target),
    purpose: 'export',
    material: digest,
  }
  const payload = JSON.stringify([
    revision.artifactId,
    revision.revisionId,
    digest,
    target,
    String(identity.ino),
  ])
  return gate.invoke({
    key: 'export',
    scope,
    payload,
    title: '导出指定版本到新文件？',
    detail:
      '版本 ' +
      revision.version +
      ' · ' +
      revision.revisionId +
      '\n' +
      target +
      '\n仅创建新文件，不覆盖已有内容。',
    authority: () => ({
      enabled: enabled(),
      version: '1',
      ceiling: ['write'],
      resources: [scope.target],
      isolated: true,
    }),
    async perform() {
      if (root) await verifyRoot(root)
      const current = await lstat(parent, { bigint: true })
      if (
        !current.isDirectory() ||
        current.dev !== identity.dev ||
        current.ino !== identity.ino ||
        (await realpath(parent)) !== parent
      )
        throw new ActionError('导出目标已变化。')
      signal.throwIfAborted()
      const handle = await open(target, 'wx', 0o600).catch(() => {
        throw new ActionError('目标已存在或不可写，请另存到新文件。')
      })
      try {
        try {
          await handle.writeFile(revision.content, { encoding: 'utf8', signal })
          await handle.sync()
        } finally {
          await handle.close()
        }
      } catch {
        throw new UnknownEffect('写入未能确认，请核对目标文件。')
      }
      return '已导出版本 ' + revision.version + ' · ' + basename(target)
    },
    evidence: () => digest,
  })
}
