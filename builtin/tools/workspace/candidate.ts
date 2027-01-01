import { z } from 'zod'
import { fingerprint, ActionError } from '@faber/actions'
import type { ChangeSet, ChangeFile, WorkspaceRoot } from '@faber/runtime/domain'
import { disk, fileLimit, parentOf, safePath, treeDigest, type Tree } from './tree'

const text = z
  .string()
  .max(32000)
  .refine((t) => !t.includes('\0') && !t.includes('\r') && Buffer.from(t).toString() === t)
const path = z.string().refine(safePath)
export const operations = {
  list: z.strictObject({ prefix: z.string().max(512).default(''), offset: z.int().nonnegative().default(0) }),
  search: z.strictObject({
    query: z.string().min(1).max(256),
    prefix: z.string().max(512).default(''),
    offset: z.int().nonnegative().default(0),
  }),
  read: z.strictObject({
    path,
    start: z.int().positive().default(1),
    count: z.int().positive().max(160).default(80),
  }),
  proposeEdits: z.strictObject({
    edits: z
      .array(z.strictObject({ path, before: text, after: text, create: z.boolean().optional() }))
      .min(1)
      .max(24),
  }),
  inspectDiff: z.strictObject({}),
  runCheck: z.strictObject({ path, profile: z.enum(['isolated', 'vitest']) }),
}
export type Tool = keyof typeof operations
const normalize = (s: string) => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const digest = (s: string | null) => (s === null ? null : fingerprint(s))

export function changeFile(
  path: string,
  before: string | null,
  after: string | null,
  beforeIdentity: string | null,
): ChangeFile {
  return { path, before, after, beforeIdentity, beforeHash: digest(before), afterHash: digest(after) }
}

export class Candidate {
  readonly files: Map<string, string>
  private reads = new Map<string, { digest: string; chunks: string[] }>()
  constructor(
    readonly root: WorkspaceRoot,
    private base: Tree,
    public current?: ChangeSet,
  ) {
    this.files = new Map(base.files)
    for (const f of current?.files ?? []) {
      if (
        f.after === null ||
        (base.identities.get(f.path) ?? null) !== f.beforeIdentity ||
        digest(this.files.get(f.path) ?? null) !== f.beforeHash
      )
        throw new ActionError('原始文件已变化，请重新创建任务。')
      this.files.set(f.path, f.after)
    }
    if (current && this.digest !== current.digest) throw new ActionError('工作区快照已变化，请重新创建任务。')
  }
  get digest() {
    return treeDigest(this.files)
  }
  find({ prefix, offset, query }: { prefix: string; offset: number; query?: string }) {
    const rows: { path: string; line?: number; snippet?: string }[] = []
    const needle = query?.toLowerCase()
    let matches = 0
    outer: for (const key of [...this.files.keys()].sort()) {
      if (!key.startsWith(prefix)) continue
      if (!needle || key.toLowerCase().includes(needle)) {
        if (matches++ >= offset) rows.push({ path: key })
        if (rows.length >= 40) break
      }
      if (needle) {
        const lines = this.files.get(key)!.split('\n')
        for (const [i, line] of lines.entries()) {
          const pos = line.toLowerCase().indexOf(needle)
          if (pos < 0 || matches++ < offset) continue
          rows.push({ path: key, line: i + 1, snippet: line.slice(Math.max(0, pos - 70), pos + 130) })
          if (rows.length >= 20) break outer
        }
      }
    }
    while (JSON.stringify(rows).length > 5500) rows.pop()
    return {
      rows,
      next:
        matches > offset + rows.length || rows.length >= (needle ? 20 : 40)
          ? offset + rows.length
          : undefined,
      excluded: this.base.excluded,
    }
  }
  read({ path, start, count }: z.infer<typeof operations.read>) {
    const file = this.files.get(path)
    if (file === undefined) throw new ActionError('NOT_AVAILABLE')
    const lines = normalize(file).split('\n')
    if (start > lines.length) throw new ActionError('INVALID_RANGE')
    const chunk = lines.slice(start - 1, start - 1 + count)
    while (chunk.length && Buffer.byteLength(chunk.join('\n')) > 12000) chunk.pop()
    if (!chunk.length) throw new ActionError('LINE_TOO_LONG')
    const text = chunk.join('\n'),
      end = start + chunk.length - 1,
      hash = fingerprint(file)
    const last = this.reads.get(path)
    this.reads.set(path, { digest: hash, chunks: [...(last?.digest === hash ? last.chunks : []), text] })
    return { path, start, end, text, digest: hash }
  }
  async propose({ edits }: z.infer<typeof operations.proposeEdits>): Promise<ChangeSet> {
    const next = new Map(this.files)
    const grouped = new Map<string, typeof edits>()
    for (const e of edits) grouped.set(e.path, [...(grouped.get(e.path) ?? []), e])
    for (const [name, changes] of grouped) {
      const old = this.files.get(name)
      let result: string
      if (old === undefined) {
        const e = changes[0]!
        if (
          changes.length !== 1 ||
          !e.create ||
          e.before ||
          !e.after ||
          !this.base.folders.has(parentOf(name)) ||
          [...next.keys()].some((n) => n.toLowerCase() === name.toLowerCase()) ||
          (await disk(this.root, name)) !== null
        )
          throw new ActionError('INVALID_NEW_FILE')
        result = e.after
      } else {
        const read = this.reads.get(name)
        if (!read || read.digest !== fingerprint(old)) throw new ActionError('READ_CURRENT_VERSION_FIRST')
        const value = normalize(old)
        const bom = old.startsWith('\uFEFF') ? '\uFEFF' : ''
        const newline = old.includes('\r\n') ? '\r\n' : old.includes('\r') ? '\r' : '\n'
        if (bom + value.replaceAll('\n', newline) !== old) throw new ActionError('MIXED_NEWLINES')
        const ranges = changes
          .map((e) => {
            const start = value.indexOf(e.before)
            if (
              e.create ||
              !e.before ||
              start === -1 ||
              start !== value.lastIndexOf(e.before) ||
              !read.chunks.some((c) => c.includes(e.before))
            )
              throw new ActionError('UNREAD_OR_AMBIGUOUS')
            return { start, end: start + e.before.length, after: e.after }
          })
          .sort((a, b) => b.start - a.start)
        let cursor = value.length,
          updated = value
        for (const r of ranges) {
          if (r.end > cursor) throw new ActionError('OVERLAPPING_EDITS')
          updated = updated.slice(0, r.start) + r.after + updated.slice(r.end)
          cursor = r.start
        }
        result = bom + updated.replaceAll('\n', newline)
      }
      if (result === old || Buffer.byteLength(result) > fileLimit)
        throw new ActionError('NO_CHANGE_OR_TOO_LARGE')
      next.set(name, result)
    }
    const files: ChangeFile[] = []
    for (const path of [...next.keys()].sort()) {
      const before = this.base.files.get(path) ?? null,
        after = next.get(path)!
      if (before !== after)
        files.push(changeFile(path, before, after, this.base.identities.get(path) ?? null))
    }
    if (!files.length || files.length > 24 || Buffer.byteLength(JSON.stringify(files)) > 2 * 1024 * 1024)
      throw new ActionError('CHANGE_SET_LIMIT')
    const change: ChangeSet = {
      changeId: crypto.randomUUID(),
      parentId: this.current?.changeId ?? null,
      files,
      digest: treeDigest(next),
      reverse: false,
    }
    for (const path of grouped.keys()) {
      this.files.set(path, next.get(path)!)
      this.reads.delete(path)
    }
    this.current = change
    return change
  }
}
