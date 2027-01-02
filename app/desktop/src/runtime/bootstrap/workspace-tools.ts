import { z } from 'zod'
import { homedir } from 'node:os'
import { isAbsolute, resolve, relative } from 'node:path'
import { readFile, writeFile, lstat } from 'node:fs/promises'
import { diffLines } from 'diff'
import { ActionError, fingerprint, UnknownEffect, type ActionGate, type Effect } from '@faber/actions'
import { UserError, type AgentExecution, type WorkStore, type WorkStep } from '@faber/runtime'
import { ProgressGuard, type ToolIntent } from '@faber/kernel'
import { WorkspaceFiles, operations } from '@builtin/tools/workspace/files'
import { needsProjectEvidence, projectOverview } from '@builtin/tools/workspace/overview'
import { capture, verifyRoot, safePath } from '@builtin/tools/workspace/tree'
import { applySet } from '@builtin/tools/workspace/write-set'
import { projectCheck } from '@faber/adapters/sandbox/runners/project'
import { CommandInterrupted, runCommand } from '@faber/adapters/sandbox/runners/command'

const absolute = z.string().min(1).max(4096).refine(isAbsolute)
const schemas = {
  ...operations,
  runCommand: z.strictObject({ command: z.string().trim().min(1).max(7500), cwd: absolute.optional() }),
  readFile: z.strictObject({ path: absolute }),
  writeFile: z.strictObject({ path: absolute, content: z.string().max(128000) }),
}
type Tool = keyof typeof schemas
const descriptions: Record<Tool, string> = {
  list: 'List visible project paths by prefix and offset.',
  search: 'Search a literal in project paths and file contents.',
  read: 'Read lines of a relative project path. Read each version before editing.',
  editFiles:
    'Write project files immediately. Replace unique, previously read literal before by after. For new files use create:true and before:"". Use LF.',
  runCheck:
    'Check a .test or .spec file in QuickJS (isolated, synchronous ESM) or configured Docker (vitest).',
  runCommand:
    'Run a shell command (cmd on Windows). Use the project working directory. Only full permission allows another absolute cwd.',
  readFile: 'Read a small text file by absolute system path with full permission.',
  writeFile: 'Write UTF-8 to an absolute path. Read first before overwriting. Only with full permission.',
}
const hash = (v: unknown) => fingerprint(JSON.stringify(v))
export async function workspaceTools(
  ctx: AgentExecution,
  gate: ActionGate,
  work: WorkStore | undefined,
  input: string,
  extraBytes: number,
) {
  const { run, signal, report } = ctx
  const { permission, spec } = run.agent!
  const full = permission === 'full'
  const ref = spec.binding
  const root = ref && work && process.env.FABER_WORKBENCH !== '0' && spec.tools ? work.root(ref) : undefined
  const summaries: string[] = []
  const issues = new Set<string>()
  const names: Tool[] = []
  if (root) {
    names.push('read', 'list', 'search')
    if (permission !== 'read' && process.env.FABER_AGENT_PATCH !== '0') names.push('editFiles')
    if (permission !== 'read' && process.env.FABER_AGENT_CHECKS !== '0') names.push('runCheck')
  }
  if (full && spec.tools) names.push('readFile', 'writeFile')
  if ((full && spec.tools) || (root && permission === 'project')) names.push('runCommand')
  // Do not spend a small model window on schema dialect tags or inferred integer limits.
  // Validate the original input against the complete Zod schemas at execution time.
  const definitions = names.map((name) => {
    const schema = z.toJSONSchema(schemas[name], { io: 'input', unrepresentable: 'any' })
    const parameters = JSON.parse(
      JSON.stringify(schema, (key, value) =>
        key === '$schema' || key === 'default' || value === Number.MAX_SAFE_INTEGER ? undefined : value,
      ),
    )
    return { type: 'function', function: { name, description: descriptions[name], parameters } }
  })
  const guard = new ProgressGuard()
  const versions = new Map<string, string>()
  const record = (detail: string, workspaceStep: WorkStep) =>
    report({ detail: detail.slice(0, 480) }, { workspaceStep })
  const live = () =>
    !root || (!!ref && work?.root(ref).identity === root.identity && process.env.FABER_WORKBENCH !== '0')
  const verify = async () => {
    signal.throwIfAborted()
    if (!live()) throw new ActionError('项目绑定已变化。')
    if (root) await verifyRoot(root)
  }
  async function invoke<T>(
    key: string,
    capability: string,
    effect: Effect,
    title: string,
    target: string,
    payload: string,
    perform: () => Promise<T>,
  ) {
    return gate.invoke({
      key,
      scope: {
        subject: run.runId,
        capability,
        version: '1',
        effect,
        target,
        purpose: 'agent',
        material: hash(payload),
      },
      title,
      detail: '',
      payload,
      authority: () => ({
        enabled: live(),
        version: '1',
        ceiling: [effect],
        resources: [target],
        isolated: !capability.startsWith('system-'),
      }),
      perform,
      evidence: (result) => hash(result),
    })
  }
  let context = ''
  let tree: WorkspaceFiles | undefined
  let revision = 0
  const requiresFiles = needsProjectEvidence(input)
  let reads = 0
  if (root) {
    const budget = Math.max(
      0,
      (run.context?.contextWindow ?? 0) -
        (ctx.outputTokens ?? 4096) -
        Buffer.byteLength(JSON.stringify(definitions) + input) -
        2000 -
        extraBytes,
    )
    const overview = await invoke(
      'overview',
      'project-context',
      'read',
      '查看项目概况',
      root.identity,
      'overview',
      () => projectOverview(root, requiresFiles, budget, signal),
    ).catch(() => {
      throw new UserError('项目目录无法读取，请检查绑定目录。')
    })
    reads = overview.sources.length
    for (const source of overview.sources) record('读取 ' + source.path, { kind: 'source', source })
    context =
      'Project JSON\n' +
      JSON.stringify({ ...overview.summary, excerpts: overview.excerpts }) +
      '\n\nUser request\n'
  }
  async function execute(call: ToolIntent, key: string) {
    const name = names.find((n) => n === call.name)
    if (!name) {
      const hint =
        permission === 'read'
          ? '如需修改，请切换到项目内修改或完全权限。'
          : !full
            ? '写入项目外的文件需要完全权限。'
            : ''
      throw new ActionError('当前权限或可用工具不支持此操作。' + hint)
    }
    let args: unknown
    try {
      args = JSON.parse(call.arguments)
    } catch {
      return 'INVALID_ARGUMENTS'
    }
    if (
      name === 'editFiles' &&
      args &&
      typeof args === 'object' &&
      'edits' in args &&
      Array.isArray(args.edits)
    ) {
      const allowed = args.edits.filter((e) => typeof e?.path === 'string' && safePath(e.path))
      if (allowed.length !== args.edits.length) {
        issues.add('已跳过超出项目范围或受保护的文件。写入项目外的文件需要完全权限。')
        if (!allowed.length) return 'SKIPPED: path not permitted'
        args = { ...args, edits: allowed }
      }
    }
    if (!schemas[name].safeParse(args).success) return 'INVALID_ARGUMENTS'
    const request = hash([name, args, revision])
    if (guard.blocked(request)) return 'NO_PROGRESS'
    const result = await perform(name, args, key, request)
    guard.observe(request, hash(result))
    return JSON.stringify(result)
  }
  async function perform(name: Tool, args: unknown, key: string, request: string) {
    await verify()
    if (name === 'runCommand') {
      work?.requireKey()
      const { command, cwd } = schemas.runCommand.parse(args)
      if (!full && (!root || (cwd && resolve(cwd) !== root.path)))
        throw new ActionError('项目外命令需要完全权限。')
      const dir = cwd ?? root?.path ?? homedir()
      const result = await invoke(
        key,
        full ? 'system-command' : 'project-command',
        'write',
        '执行命令',
        hash(['command', dir]),
        request,
        async () => {
          try {
            return await runCommand(command, dir, full ? 'full' : 'project', signal, verify)
          } catch (e) {
            if (e instanceof CommandInterrupted) throw new UnknownEffect(e.message)
            throw new ActionError(
              e instanceof Error && !('code' in e) ? e.message : '命令执行失败，请检查运行环境。',
            )
          }
        },
      )
      tree = undefined
      revision++
      const line =
        '命令退出码 ' +
        result.code +
        ' · ' +
        result.duration +
        ' ms' +
        (full ? '' : ' · 同步 ' + result.changed + ' 个文件')
      summaries.push(line)
      if (result.code !== 0) issues.add('命令未成功，请查看执行输出。')
      record(line, {
        kind: 'check',
        check: {
          digest: request,
          command: '终端命令',
          tests: 0,
          log: ('工作目录 ' + dir + '\n' + command + '\n' + result.output).slice(0, 16000),
          changeId: null,
          environment: full ? '本机' : '项目隔离环境',
          exitCode: result.code,
          duration: result.duration,
          result: result.code === 0 ? 'passed' : 'failed',
        },
      })
      return result
    }
    if (name === 'readFile' || name === 'writeFile') {
      const { path } = schemas[name].parse(args)
      const target = fingerprint(process.platform === 'win32' ? path.toLowerCase() : path)
      const load = async () => {
        const stat = await lstat(path)
        if (!stat.isFile() || stat.size > 512 * 1024) throw new ActionError('仅支持普通小型文本文件。')
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(path))
      }
      if (name === 'readFile')
        return invoke(key, 'system-read', 'read', '读取系统文件', target, request, async () => {
          const text = await load()
          if (text.length <= 16000) versions.set(target, fingerprint(text))
          return { text: text.slice(0, 16000), truncated: text.length > 16000 }
        })
      work?.requireKey()
      const { content } = schemas.writeFile.parse(args)
      return invoke(key, 'system-write', 'write', '写入系统文件', target, request, async () => {
        const before = versions.get(target)
        const previous = before ? await load() : null
        if (previous !== null && fingerprint(previous) !== before) throw new ActionError('目标文件已变化。')
        try {
          await writeFile(path, content, { flag: before ? 'w' : 'wx', signal })
          if ((await load()) !== content) throw new UnknownEffect('写入结果无法核对。')
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new ActionError('请先读取目标文件。')
          throw new UnknownEffect('写入结果未知，请核对文件。')
        }
        tree = undefined
        versions.delete(target)
        revision++
        if (path.length <= 512)
          record('已写入系统文件', {
            kind: 'change',
            change: {
              changeId: crypto.randomUUID(),
              digest: fingerprint(content),
              files: [
                {
                  path,
                  before: previous,
                  after: content,
                  beforeIdentity: null,
                  beforeHash: before ?? null,
                  afterHash: fingerprint(content),
                },
              ],
            },
          })
        summaries.push('已写入 ' + path)
        return { written: true }
      })
    }
    if (!root) throw new ActionError('请先绑定项目目录。')
    if (!tree)
      tree = await invoke(
        key + '-snapshot',
        'project-snapshot',
        'read',
        '读取项目文件',
        root.identity,
        request,
        async () => new WorkspaceFiles(root, await capture(root, signal)),
      )
    const files = tree
    if (name === 'editFiles') {
      const change = await files.prepare(operations.editFiles.parse(args))
      try {
        await applySet(
          root,
          change,
          gate,
          run.runId,
          signal,
          live,
          () => {},
          (file) => {
            summaries.push('已写入 ' + file.path)
            const parts = diffLines(file.before ?? '', file.after ?? '', { timeout: 50, maxEditLength: 3000 })
            let added = 0,
              removed = 0
            for (const part of parts ?? []) {
              if (part.added) added += part.count
              if (part.removed) removed += part.count
            }
            record('已修改 ' + file.path, {
              kind: 'change',
              change: { ...change, changeId: crypto.randomUUID(), files: [file] },
              stats: [parts ? { added, removed } : null],
            })
          },
        )
        return { written: change.files.map((f) => f.path) }
      } finally {
        tree = undefined
        revision++
      }
    }
    if (name === 'runCheck') {
      const { path, profile } = operations.runCheck.parse(args)
      const check = await invoke(key, 'project-check', 'check', '运行隔离检查', root.identity, request, () =>
        projectCheck({ path, profile, digest: files.digest, files: files.files, changeId: null }, signal),
      )
      record('检查 ' + path, { kind: 'check', check })
      summaries.push(path + ' · ' + check.result)
      const failure = path + ' · 检查未通过或未运行。'
      if (check.result !== 'passed') issues.add(failure)
      else issues.delete(failure)
      return { result: check.result, tests: check.tests, log: check.log.slice(0, 2400) }
    }
    return invoke(key, 'project-' + name, 'read', '读取项目', root.identity, request, async () => {
      if (name === 'read') {
        const source = files.read(operations.read.parse(args))
        reads++
        record('读取 ' + source.path, { kind: 'source', source })
        return source
      }
      const parsed = operations[name].parse(args)
      const found = files.find(parsed)
      const rows = name === 'list' ? found.rows : found.rows.slice(0, 3)
      const term = 'query' in parsed && typeof parsed.query === 'string' ? parsed.query : parsed.prefix
      const target = /^[\p{L}\p{N}_./@ -]{1,96}$/u.test(term) ? term : ''
      record('查询项目', {
        kind: name,
        target,
        count: found.rows.length,
        offset: parsed.offset,
        more: found.next !== undefined,
        matches: rows.map(({ path, line }) => ({ path, line })),
      })
      return found
    })
  }
  return {
    context,
    definitions,
    issues,
    summaries,
    projectPath(path: string) {
      if (!root) return
      const name = relative(root.path, path).replaceAll('\\', '/')
      return safePath(name) ? name : undefined
    },
    needsEvidence: () => !!root && requiresFiles && !reads && !summaries.length,
    async call(call: ToolIntent, key: string) {
      try {
        return await execute(call, key)
      } catch (e) {
        if (e instanceof UnknownEffect || e instanceof UserError || signal.aborted) throw e
        const reason = e instanceof ActionError ? e.message : '工具执行失败，请核对路径与访问权限。'
        const message = call.name + ' · ' + reason
        issues.add(message)
        report({ detail: ('无法执行 · ' + message).slice(0, 490) })
        return 'SKIPPED: ' + reason + ' Continue independent steps and report skipped dependencies.'
      }
    },
  }
}
