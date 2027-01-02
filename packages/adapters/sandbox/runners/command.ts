import { spawn, execFile } from 'node:child_process'
import { promisify, stripVTControlCharacters } from 'node:util'
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, dirname, delimiter, isAbsolute, relative } from 'node:path'
import launcher from './ProjectProcess.cs?raw'

type Snapshot = Map<string, string>
export interface CommandResult {
  code: number | null
  output: string
  duration: number
  changed: number
}
export class CommandInterrupted extends Error {}
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
const stat = (path: string) =>
  lstat(path).catch((e) => {
    if (!absent(e)) throw e
  })
const same = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
const excluded =
  /^(?:\.git|\.ssh|\.aws|\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.gnupg|id_rsa|id_ed25519|credentials|secrets?|.*\.(?:key|pem|pfx|p12|kdbx))$/i
const fileHash = async (p: string) =>
  createHash('sha256')
    .update(await readFile(p))
    .digest('hex')

// Only ordinary files cross the isolation boundary. Never follow junctions or shared file handles.
async function snapshot(root: string, signal: AbortSignal, copyTo?: string) {
  if (!same(await realpath(root), root) || !(await lstat(root)).isDirectory())
    throw new Error('隔离目录身份已改变。')
  const files: Snapshot = new Map()
  let bytes = 0
  async function visit(dir: string) {
    for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
      signal.throwIfAborted()
      if (excluded.test(entry.name) || /[ .]$|:/.test(entry.name)) continue
      const name = join(dir, entry.name),
        path = join(root, name)
      if (entry.isSymbolicLink()) {
        if (!copyTo) throw new Error('命令生成了不允许同步的链接。')
        continue
      }
      if (entry.isDirectory()) {
        if (copyTo) await mkdir(join(copyTo, name))
        await visit(name)
      } else if (entry.isFile()) {
        const info = await lstat(path)
        if (info.nlink !== 1 || !info.isFile()) throw new Error('无法隔离包含多重链接的项目。')
        bytes += info.size
        if (files.size >= 120000 || bytes > 3 * 1024 ** 3 || info.size > 256 * 1024 ** 2)
          throw new Error('项目超出命令隔离容量。')
        if (copyTo) await copyFile(path, join(copyTo, name), constants.COPYFILE_EXCL)
        files.set(name, await fileHash(copyTo ? join(copyTo, name) : path))
      }
    }
  }
  await visit('')
  return files
}

async function sync(
  root: string,
  work: string,
  before: Snapshot,
  signal: AbortSignal,
  verify: () => Promise<void>,
) {
  const after = await snapshot(work, signal)
  const changes = [...new Set([...before.keys(), ...after.keys()])].filter(
    (k) => before.get(k) !== after.get(k),
  )
  async function validate(name: string, create: boolean) {
    const path = join(root, name)
    let dir = root
    for (const part of dirname(name).split(/[\\/]/)) {
      if (part === '.') continue
      dir = join(dir, part)
      const entry = await stat(dir)
      if (!entry) {
        if (before.has(name)) throw new Error('项目目录已变化。')
        if (!create) return
        await mkdir(dir)
      } else if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('目录包含链接。')
    }
    const current = await stat(path)
    if (
      (current && (!current.isFile() || current.nlink !== 1)) ||
      (current ? await fileHash(path) : undefined) !== before.get(name)
    )
      throw new Error('命令执行期间目标已变化。')
  }
  await verify()
  for (const name of changes) {
    signal.throwIfAborted()
    await validate(name, false)
  }
  let started = false
  try {
    for (const name of changes) {
      signal.throwIfAborted()
      await verify()
      await validate(name, true)
      const path = join(root, name)
      started = true
      if (!after.has(name)) await unlink(path)
      else if (!before.has(name)) await copyFile(join(work, name), path, constants.COPYFILE_EXCL)
      else {
        const temp = join(dirname(path), '.faber-' + randomUUID())
        await copyFile(join(work, name), temp, constants.COPYFILE_EXCL)
        try {
          await validate(name, false)
          await rename(temp, path)
        } finally {
          await unlink(temp).catch(() => {})
        }
      }
      if (after.has(name) && (await fileHash(path)) !== after.get(name)) throw new Error('写入复核失败。')
    }
    return changes.length
  } catch (e) {
    if (started) throw new CommandInterrupted('同步中断，部分项目文件可能已修改。')
    throw e
  }
}

async function prepareWindows(base: string, stage: string, project: boolean, signal: AbortSignal) {
  const windows = process.env.SystemRoot!
  const csc = join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const file = join(base, 'ProjectProcess.cs'),
    exe = join(base, 'ProjectProcess.exe')
  await writeFile(file, launcher)
  await promisify(execFile)(csc, ['/nologo', '/platform:x64', '/out:' + exe, file], {
    cwd: base,
    windowsHide: true,
    signal,
  })
  if (!project) return { exe, env: process.env }
  const bin = join(stage, 'bin'),
    home = join(stage, 'home'),
    temp = join(stage, 'tmp')
  for (const dir of [bin, home, temp]) await mkdir(dir)
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir) || !(await stat(join(dir, 'node.exe')))?.isFile()) continue
    await copyFile(join(dir, 'node.exe'), join(bin, 'node.exe'))
    const npm = join(dir, 'node_modules', 'npm')
    if ((await stat(npm))?.isDirectory()) {
      await cp(npm, join(bin, 'node_modules', 'npm'), { recursive: true })
      for (const name of ['npm', 'npx'])
        await writeFile(
          join(bin, name + '.cmd'),
          '@"%~dp0node.exe" "%~dp0node_modules\\npm\\bin\\' + name + '-cli.js" %*\r\n',
        )
    }
    break
  }
  const system = join(windows, 'System32')
  const env: NodeJS.ProcessEnv = {
    SystemRoot: windows,
    windir: windows,
    ComSpec: join(system, 'cmd.exe'),
    PATH: [bin, system, windows].join(';'),
    PATHEXT: '.COM;.EXE;.BAT;.CMD',
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: home,
    APPDATA: home,
    TEMP: temp,
    TMP: temp,
    npm_config_cache: join(home, 'npm-cache'),
    npm_config_userconfig: join(home, '.npmrc'),
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
    CI: 'true',
    NODE_OPTIONS: '--preserve-symlinks --preserve-symlinks-main',
  }
  return { exe, env }
}

function launch(exe: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal) {
  return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    signal.throwIfAborted()
    const child = spawn(exe, args, { cwd, env, windowsHide: true, detached: process.platform !== 'win32' })
    let output = ''
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-32768)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.stdin.on('error', () => {})
    let killTimer: NodeJS.Timeout | undefined
    const cancel = () => {
      if (process.platform === 'win32') {
        void writeFile(join(cwd, 'cancel'), '').catch(() => child.kill())
        killTimer = setTimeout(() => child.kill(), 5000)
      } else if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill()
        }
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    child.stdin.end()
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(killTimer)
      signal.removeEventListener('abort', cancel)
      if (signal.aborted || code === null)
        return reject(new CommandInterrupted('命令中断，请核对已执行的操作。'))
      resolve({
        code,
        output: stripVTControlCharacters(output)
          .replace(/(authorization|api[_-]?key|token|password)\s*[:=]\s*[^\r\n]+/gi, '$1 [已隐藏]')
          .slice(-12000),
      })
    })
  })
}

export async function runCommand(
  command: string,
  cwd: string,
  permission: 'project' | 'full',
  signal: AbortSignal,
  verify: () => Promise<void>,
): Promise<CommandResult> {
  const started = Date.now()
  if (permission !== 'project' && permission !== 'full') throw new Error('当前权限禁止执行命令。')
  const project = permission === 'project'
  await verify()
  if (!isAbsolute(cwd) || /[\0\r\n]/.test(command) || !command.trim() || command.length > 7500)
    throw new Error('命令参数无效。')
  if (process.platform !== 'win32') {
    if (project) throw new Error('当前系统没有可用的项目隔离环境，命令未运行。')
    return {
      ...(await launch('/bin/sh', ['-c', command], cwd, process.env, signal)),
      duration: Date.now() - started,
      changed: 0,
    }
  }
  const temp = await realpath(tmpdir())
  const rel = relative(cwd, temp)
  if (
    project &&
    (!same(await realpath(cwd), cwd) || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..\\')))
  ) {
    throw new Error('项目目录不能包含隔离目录。')
  }
  const base = await mkdtemp(join(temp, 'faber-command-'))
  try {
    const stage = join(base, 'stage'),
      work = join(stage, 'project')
    await mkdir(work, { recursive: true })
    const { exe, env } = await prepareWindows(base, stage, project, signal)
    const original = project ? await snapshot(cwd, signal, work) : undefined
    await verify()
    const result = await launch(
      exe,
      [permission, stage, project ? work : cwd, command, String(process.pid)],
      base,
      env,
      signal,
    )
    if (result.code === 125 && result.output.includes('Faber launcher:'))
      throw new Error('无法启动 Windows 隔离执行器，命令未执行。')
    const changed = original ? await sync(cwd, work, original, signal, verify) : 0
    return { ...result, duration: Date.now() - started, changed }
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
