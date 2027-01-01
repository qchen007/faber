import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, join, parse, resolve, dirname } from 'node:path'
import { fingerprint, ActionError } from '@faber/actions'
import type { WorkspaceRoot } from '@faber/runtime/domain'
import ignore from 'ignore'

export const fileLimit = 512 * 1024
const blocked =
  /^(?:node_modules|dist|out|build|coverage|target|vendor|__pycache__|credentials?|secrets?|id_rsa|id_ed25519|desktop\.ini|thumbs\.db|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|\.(?:key|p12|pem|pfx|der|crt|kdbx|sqlite|db|log|map)$|(?:^|[._-])(?:secrets?|credentials?|tokens?|passwords?)(?:[._-]|$)/i
export function safePath(path: string) {
  return (
    path.length > 0 &&
    path.length <= 512 &&
    path
      .split('/')
      .every(
        (part) =>
          !!part &&
          !part.startsWith('.') &&
          !/[ .]$|[\\:*?"<>|~\p{Cc}\p{Cf}]/u.test(part) &&
          !blocked.test(part),
      )
  )
}
function reject(): never {
  throw new ActionError('文件不可用、目录已变化或超出项目范围。')
}
const absent = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'
const statOrNull = async (path: string) =>
  lstat(path, { bigint: true }).catch((e) => (absent(e) ? null : reject()))
const native = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path)

async function rootId(path: string) {
  if (!path || path.startsWith('\\\\') || resolve(path) !== path || parse(path).root === path) reject()
  const st = await statOrNull(path)
  if (!st?.isDirectory() || !st.ino || native(await realpath(path)) !== native(path)) reject()
  return fingerprint([native(path), st.dev, st.ino, st.birthtimeNs].join('|'))
}
export async function selectRoot(path: string): Promise<WorkspaceRoot> {
  const identity = await rootId(path)
  return { path, name: basename(path), branch: await readBranch(path), identity }
}
export async function currentBranch(root: WorkspaceRoot) {
  await verifyRoot(root)
  return readBranch(root.path)
}
async function readBranch(path: string) {
  let branch = '非 Git 目录'
  const git = join(path, '.git')
  const st = await statOrNull(git)
  if (st) branch = 'Git'
  if (st?.isDirectory()) {
    const head = await readOrdinary(join(git, 'HEAD'), 1024).catch(() => null)
    if (head)
      branch =
        head.text
          .trim()
          .replace(/^ref: refs\/heads\//, '')
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .slice(0, 120) || branch
  }
  return branch
}
export async function verifyRoot(root: WorkspaceRoot) {
  if ((await rootId(root.path)) !== root.identity) reject()
}
async function readBytes(path: string, limit: number) {
  const st = await statOrNull(path)
  if (!st) return null
  if (
    !st.isFile() ||
    !st.ino ||
    st.nlink !== 1n ||
    st.size > limit ||
    native(await realpath(path)) !== native(path)
  )
    reject()
  const fd = await open(path, 'r')
  try {
    const same = async () => {
      const opened = await fd.stat({ bigint: true })
      if (
        st.dev !== opened.dev ||
        st.ino !== opened.ino ||
        opened.nlink !== 1n ||
        st.ctimeNs !== opened.ctimeNs ||
        st.size !== opened.size ||
        st.mtimeNs !== opened.mtimeNs
      )
        reject()
    }
    await same()
    const data = Buffer.alloc(Number(st.size))
    let offset = 0
    while (offset < data.length) {
      const { bytesRead } = await fd.read(data, offset, data.length - offset, offset)
      if (!bytesRead) reject()
      offset += bytesRead
    }
    await same()
    return {data, st}
  } finally {
    await fd.close()
  }
}
async function readOrdinary(path: string, limit = fileLimit) {
  const file=await readBytes(path,limit)
  if(!file)return null
  const {data,st}=file
  if (data.includes(0)) reject()
  return {
    identity: fingerprint([st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join('/')),
    text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data),
    mode: Number(st.mode),
    hash: fingerprint(data),
  }
}
type Rules = { base: string; filter: ReturnType<typeof ignore> }
async function rule(folder: string, base: string) {
  const file = await readOrdinary(join(folder, '.gitignore'), 65536)
  return { base, filter: ignore().add(file?.text ?? '') }
}
function ignored(filters: Rules[], relative: string) {
  return filters.some((r) => r.filter.ignores(relative.slice(r.base.length)))
}
// Recheck ancestors and ignore rules even for files not present in the original manifest.
export async function disk(root: WorkspaceRoot, relative: string) {
  const {path}=await locate(root,relative,false)
  return readOrdinary(path)
}
async function locate(root:WorkspaceRoot, relative:string, directory:boolean) {
  await verifyRoot(root)
  if(directory&&!relative)return {path:root.path,rules:[] as Rules[]}
  if (!safePath(relative)) reject()
  const parts = relative.split('/')
  let dir = root.path,
    base = ''
  const rules: Rules[] = []
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1
    rules.push(await rule(dir, base))
    if (ignored(rules, base + part + (last && !directory ? '' : '/'))) reject()
    const names = await readdir(dir)
    if (names.some((n) => n !== part && n.toLowerCase() === part.toLowerCase())) reject()
    dir = join(dir, part)
    if (last && !directory) return {path:dir,rules}
    if (!(await statOrNull(dir))?.isDirectory() || native(await realpath(dir)) !== native(dir)) reject()
    if (last) return {path:dir,rules}
    base += part + '/'
  }
  return reject()
}

// UI browsing is local only. Revalidate the root, ancestry and ignore rules on every request.
export async function listDirectory(root:WorkspaceRoot,relative:string) {
  const {path,rules}=await locate(root,relative,true)
  const base=relative?relative+'/':''
  rules.push(await rule(path,base))
  const entries=await readdir(path,{withFileTypes:true})
  const files=entries.flatMap(entry=>{
    const name=base+entry.name
    const directory=entry.isDirectory()
    if ((!entry.isFile()&&!directory)||entry.isSymbolicLink()||!safePath(name)||ignored(rules,name+(directory?'/':'')))return []
    return [{path:name,directory}]
  })
  if(files.length>5000)reject()
  return files.sort((a,b)=>Number(b.directory)-Number(a.directory)||a.path.localeCompare(b.path))
}

export async function previewFile(root:WorkspaceRoot,relative:string) {
  const {path}=await locate(root,relative,false)
  const image=/\.(png|jpe?g|gif|webp)$/i.exec(relative)
  if(image){
    const file=await readBytes(path,8*1024*1024)
    if(!file)reject()
    const type=image[1]!.toLowerCase().replace(/^jpg$/,'jpeg')
    return {kind:'image' as const,content:'data:image/'+type+';base64,'+file.data.toString('base64')}
  }
  const file=await readOrdinary(path)
  if(!file)reject()
  return {kind:'text' as const,content:file.text}
}

export interface Tree {
  files: Map<string, string>
  identities: Map<string, string>
  folders: Set<string>
  excluded: number
}
export async function capture(root: WorkspaceRoot, signal: AbortSignal): Promise<Tree> {
  await verifyRoot(root)
  const files = new Map<string, string>(),
    identities = new Map<string, string>(),
    folders = new Set<string>()
  let excluded = 0,
    bytes = 0,
    visited = 0
  async function walk(base: string, filters: Rules[]) {
    signal.throwIfAborted()
    const dir = resolve(root.path, base)
    if (!(await statOrNull(dir))?.isDirectory() || native(await realpath(dir)) !== native(dir)) reject()
    const rules = filters.concat(await rule(dir, base))
    folders.add(base)
    const entries = await readdir(dir, { withFileTypes: true })
    const lower = new Set<string>()
    for (const e of entries) {
      signal.throwIfAborted()
      if (++visited > 10000 || bytes > 24 * 1024 * 1024)
        throw new ActionError('工作区过大，请选择更小的子目录。')
      const path = base + e.name
      if (!safePath(path) || ignored(rules, path + (e.isDirectory() ? '/' : '')) || e.isSymbolicLink()) {
        excluded++
        continue
      }
      if (lower.has(e.name.toLowerCase())) reject()
      lower.add(e.name.toLowerCase())
      if (e.isDirectory()) await walk(path + '/', rules)
      else if (e.isFile()) {
        const file = await readOrdinary(join(root.path, path)).catch(() => null)
        if (!file) {
          excluded++
          continue
        }
        bytes += Buffer.byteLength(file.text)
        if (bytes > 24 * 1024 * 1024) throw new ActionError('工作区过大，请选择更小的子目录。')
        files.set(path, file.text)
        identities.set(path, file.identity)
      }
    }
  }
  await walk('', [])
  await verifyRoot(root)
  return { files, folders, identities, excluded }
}
export function treeDigest(files: Map<string, string>) {
  return fingerprint(
    JSON.stringify([...files.keys()].sort().map((path) => [path, fingerprint(files.get(path)!)])),
  )
}
export function parentOf(path: string) {
  return dirname(path) === '.' ? '' : dirname(path).replaceAll('\\', '/') + '/'
}
