import { fingerprint } from '@faber/actions'
import type { WorkspaceRoot, WorkDetail } from '@faber/runtime/domain'
import { currentBranch, disk, listDirectory, verifyRoot } from './tree'

const readme = /^readme(?:[._-][a-z]{2,3}(?:-[a-z]{2,4})?)?(?:\.(?:md|mdx|rst|txt|adoc))?$/i
const manifest = /^(?:package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|composer\.json|gemfile|pubspec\.yaml|[^/]+\.csproj|cmakelists\.txt|mix\.exs|package\.swift)$/i
const sourceFile = /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|cs|c|cpp|rb|swift|php)$/i
const entry = /^(?:index|main|app|lib|server|program)\./i
type Source = WorkDetail['evidence'][number]

// This only requests stronger evidence. Every project turn gets an overview, in any language.
export function needsProjectEvidence(input: string) {
  return /项目|仓库|代码库|技术栈|架构|源码|目录结构|如何启动|怎么运行|\b(?:repo(?:sitory)?|project|codebase|architecture|tech stack|readme)\b/i.test(input)
}

function excerpt(path: string, file: string, budget: number): Source | undefined {
  const lines = file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n', 60)
  let text = lines.join('\n')
  text = text.slice(0, budget)
  while (text && Buffer.byteLength(JSON.stringify(JSON.stringify(text))) > budget)
    text = text.slice(0, Math.floor(text.length * 0.8))
  if (text && /[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1)
  if (!text.trim()) return
  return { path, start: 1, end: text.split('\n').length, text, digest: fingerprint(file) }
}

// Read only selected text files via the same path, ignore, link and size checks as the tools.
// On continuation the candidate, including new files, takes precedence over disk.
export async function projectOverview(
  root: WorkspaceRoot,
  candidate: ReadonlyMap<string, string> | undefined,
  readEntry: boolean,
  budget: number,
  signal: AbortSignal,
) {
  const branch = await currentBranch(root)
  const items = await listDirectory(root, '')
  const paths = new Set(items.map(({ path, directory }) => path + (directory ? '/' : '')))
  for (const path of candidate?.keys() ?? []) {
    const slash = path.indexOf('/')
    paths.add(slash < 0 ? path : path.slice(0, slash + 1))
  }
  const names = [...paths]
  const docs = names.filter(path => readme.test(path)).sort((a, b) => a.length - b.length)
  const manifests = names.filter(path => manifest.test(path))
  const sources: Source[] = []
  async function include(path: string, bytes: number) {
    signal.throwIfAborted()
    if (bytes < 1) return
    const text = candidate ? candidate.get(path) : (await disk(root, path).catch(() => null))?.text
    const source = text && excerpt(path, text, bytes)
    if (source) sources.push(source)
  }
  const limit = Math.max(0, Math.min(4096, Math.floor(budget * 0.65)))
  for (const path of docs.slice(0, 2)) {
    await include(path, manifests.length ? limit * 0.6 : limit)
    if (sources.length) break
  }
  for (const path of manifests.slice(0, 2)) {
    const count = sources.length
    await include(path, count ? limit * 0.4 : limit)
    if (sources.length > count) break
  }
  if (readEntry && !sources.length) {
    // A small project may have only a source file, or put its manifest one level down.
    // Limit discovery to four immediate folders and three candidate reads.
    const choices = (paths: string[]) => paths.flatMap(path => {
      const name = path.split('/').at(-1)!
      if (readme.test(name) || manifest.test(name)) return [{ path, rank: 0 }]
      if (!sourceFile.test(name) || /\.(?:test|spec|config|min)\./i.test(name)) return []
      return [{ path, rank: entry.test(name) ? 1 : 2 }]
    })
    const candidates = choices(names.filter(path => !readme.test(path) && !manifest.test(path)))
    const folders = names.filter(path => path.endsWith('/'))
      .sort((a, b) => Number(b === 'src/') - Number(a === 'src/'))
    for (const folder of folders.slice(0, 4)) {
      signal.throwIfAborted()
      if (candidates.some(c => c.rank < 2)) break
      const children = candidate
        ? [...candidate.keys()].filter(path => path.startsWith(folder) && !path.slice(folder.length).includes('/'))
        : (await listDirectory(root, folder.slice(0, -1)).catch(() => []))
            .filter(item => !item.directory).map(item => item.path)
      candidates.push(...choices(children))
    }
    for (const { path } of candidates.sort((a, b) => a.rank - b.rank).slice(0, 3)) {
      await include(path, limit)
      if (sources.length) break
    }
  }
  await verifyRoot(root)
  const entries = names.slice(0, 40)
  while (entries.length && Buffer.byteLength(JSON.stringify(entries)) > Math.min(1400, budget * 0.25))
    entries.pop()
  const summary = { project: root.name, branch, entries, total: names.length }
  const excerpts = sources.map(({ path, start, end, text }) => ({ path, start, end, text }))
  return { summary, excerpts, sources }
}
