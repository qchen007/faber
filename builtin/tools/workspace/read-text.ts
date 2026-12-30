import { lstat, open, realpath } from 'node:fs/promises'
import { relative, resolve, parse } from 'node:path'
import { z } from 'zod'
import { ActionError, fingerprint } from '@faber/actions'

export const readInput = z.strictObject({
  source: z.string().regex(/^[A-H]$/),
  startLine: z.int().positive().default(1),
  lineCount: z.int().positive().max(200).default(80),
})
export interface SelectedSource {
  alias: string
  path: string
  identity: string
  selectionId: string
}
export const maxFileBytes = 2 * 1024 * 1024
const reject = (): never => {
  throw new ActionError('文件不可用、已变化或超出范围。')
}

export async function identify(path: string) {
  const resolved = resolve(path)
  if (
    resolved.startsWith('\\\\') ||
    resolved.slice(parse(resolved).root.length).includes(':') ||
    relative(await realpath(path), resolved) !== ''
  )
    reject()
  const s = await lstat(path, { bigint: true })
  if (!s.isFile() || !s.ino || s.size > maxFileBytes) reject()
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/')
}
export async function snapshot(source: SelectedSource) {
  if ((await identify(source.path)) !== source.identity) reject()
  const file = await open(source.path, 'r')
  try {
    const stat = await file.stat({ bigint: true })
    if (
      !stat.isFile() ||
      [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/') !== source.identity
    )
      reject()
    const bytes = Buffer.alloc(Number(stat.size))
    let offset = 0
    while (offset < bytes.length) {
      const result = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!result.bytesRead) reject()
      offset += result.bytesRead
    }
    if ((await identify(source.path)) !== source.identity || bytes.includes(0)) reject()
    try {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const text = raw.replace(/\r\n?/g, '\n')
      const newline = raw.includes('\r\n') ? '\r\n' : raw.includes('\r') ? '\r' : '\n'
      return {
        text,
        version: fingerprint(bytes),
        bom: bytes.subarray(0, 3).equals(Buffer.from('\uFEFF')),
        mixed: text.replaceAll('\n', newline) !== raw,
        newline,
      }
    } catch {
      throw new ActionError('仅支持 UTF-8 文本。')
    }
  } finally {
    await file.close()
  }
}

export async function readText(source: SelectedSource, range: z.infer<typeof readInput>) {
  const { startLine, lineCount } = readInput.parse(range)
  if (source.alias !== range.source) reject()
  const { text, version } = await snapshot(source)
  const lines = text ? text.replace(/\n$/, '').split('\n') : []
  const result: string[] = []
  let size = 0
  for (let i = startLine - 1; i < lines.length && result.length < lineCount; i++) {
    const line = lines[i]!
    const length = Buffer.byteLength(line) + (result.length ? 1 : 0)
    if (size + length > 16384) {
      if (!result.length) throw new ActionError('LINE_TOO_LONG')
      break
    }
    result.push(line)
    size += length
  }
  const endLine = startLine + result.length - 1
  const more = endLine < lines.length
  return {
    source: source.alias,
    startLine,
    endLine,
    version,
    text: result.join('\n'),
    truncated: more,
    nextLine: more ? endLine + 1 : undefined,
    eof: !more,
  }
}
