import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { stripVTControlCharacters } from 'node:util'
import type { CheckReport } from '@faber/runtime/domain'
import isolated from './isolated.cjs?raw'
import container from './vitest.cjs?raw'

const resolve = createRequire(import.meta.url).resolve
type Outcome = Pick<CheckReport, 'tests' | 'result' | 'log' | 'exitCode'>
const stop = (result: Outcome['result'], log: string): Outcome => ({ result, log, exitCode: null, tests: 0 })
type Input = {
  files: Map<string, string>
  path: string
  profile: 'vitest' | 'isolated'
  digest: string
  changeId: string | null
}
async function isolate({ files, path }: Input, signal: AbortSignal, timeout: number): Promise<Outcome> {
  const worker = new Worker(isolated, {
    eval: true,
    workerData: {
      files,
      path,
      deadline: Date.now() + timeout,
      core: resolve('quickjs-emscripten-core'),
      variant: resolve('@jitl/quickjs-singlefile-cjs-release-sync'),
    },
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 96, stackSizeMb: 4 },
  })
  return new Promise<Outcome>((done) => {
    let settled = false
    const timer = setTimeout(() => finish(stop('timeout', '检查超时。')), timeout)
    const abort = () => finish(stop('cancelled', '检查已取消。'))
    function finish(value: Outcome) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      void worker.terminate()
      done(value)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.once('message', (msg) => finish({ ...msg, exitCode: msg.result === 'passed' ? 0 : 1 }))
    worker.once('error', () => finish(stop('unavailable', '隔离执行器不可用。')))
    worker.once('exit', () => finish(stop('failed', '隔离执行器已退出。')))
    if (signal.aborted) abort()
  })
}

const image = () => process.env.FABER_VITEST_IMAGE ?? ''
export function environment(profile: Input['profile']) {
  return profile === 'isolated'
    ? 'QuickJS WASM · 同步 ESM · 5 秒'
    : 'Docker · 禁止联网 · 60 秒 · ' + (/^sha256:[a-f0-9]{64}$/.test(image()) ? image() : '未配置镜像')
}

// Opt-in, immutable, preloaded Linux image. No host bind, Docker socket, automatic pulls or installs.
async function vitest({ files, path }: Input, signal: AbortSignal, timeout: number): Promise<Outcome> {
  const binary = process.env.FABER_DOCKER_PATH,
    ref = image()
  if (!binary || !isAbsolute(binary) || !/^sha256:[a-f0-9]{64}$/.test(ref) || !files.has('package-lock.json'))
    return stop('unavailable', '需配置本机 Docker、固定镜像和匹配的 package-lock.json。')
  const name = 'faber-' + randomUUID()
  const host = process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'
  const options = {
    windowsHide: true,
    cwd: tmpdir(),
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
  }
  const args = [
    '--host',
    host,
    'run',
    '--rm',
    '--name',
    name,
    '--pull=never',
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=64',
    '--memory=768m',
    '--cpus=2',
    '--user=1000:1000',
    '--tmpfs=/work:rw,exec,size=128m,uid=1000,gid=1000',
    '--tmpfs=/tmp:rw,size=64m',
    '--tmpfs=/opt/faber/node_modules/.vite:rw,size=32m,uid=1000,gid=1000',
    '--tmpfs=/opt/faber/node_modules/.vite-temp:rw,size=16m,uid=1000,gid=1000',
    '-w',
    '/work',
    '--entrypoint=node',
    '-i',
    ref,
    '-e',
    container,
  ]
  return new Promise<Outcome>((done) => {
    let output = '',
      settled = false
    const child = spawn(binary, args, options)
    const timer = setTimeout(() => finish(stop('timeout', '容器检查超时。'), true), timeout)
    const abort = () => finish(stop('cancelled', '检查已取消。'), true)
    function finish(value: Outcome, kill = false) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (kill) {
        child.kill()
        const cleanup = spawn(binary!, ['--host', host, 'rm', '-f', name], {
          ...options,
          stdio: 'ignore',
          timeout: 8000,
        })
        cleanup.on('error', () => {})
      }
      done(value)
    }
    signal.addEventListener('abort', abort, { once: true })
    child.on('error', () => finish(stop('unavailable', 'Docker 不可用。')))
    child.stdout.on('data', (b) => {
      output = (output + b.toString()).slice(-65536)
    })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify({ files: [...files], path }))
    child.once('close', (code) => {
      try {
        const value = JSON.parse(output)
        if (
          !['failed', 'empty', 'passed', 'unavailable', 'timeout'].includes(value.result) ||
          !Number.isSafeInteger(value.tests) ||
          value.tests < 0 ||
          (value.result === 'passed' && (!value.tests || code !== 0))
        )
          throw Error()
        finish({ result: value.result, tests: value.tests, exitCode: code, log: String(value.log) })
      } catch {
        finish(stop('unavailable', '容器或受控测试报告不可用。'))
      }
    })
    if (signal.aborted) abort()
  })
}

export async function projectCheck(input: Input, signal: AbortSignal, limit?: number): Promise<CheckReport> {
  const start = Date.now(),
    { profile, path, changeId, digest } = input
  const run = profile === 'isolated' ? isolate : vitest
  const invalid =
    !input.files.has(path) ||
    !/^([\p{L}\p{N}_-]+[\p{L}\p{N}_. -]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(
      path,
    )
  const outcome = signal.aborted
    ? stop('cancelled', '已取消')
    : invalid
      ? stop('unavailable', '请选择实际的 *.test 或 *.spec 文件。')
      : await run(input, signal, limit ?? (profile === 'isolated' ? 5000 : 60000)).catch(() =>
          stop('unavailable', '无法启动隔离执行器。'),
        )
  return {
    ...outcome,
    changeId,
    digest,
    environment: environment(profile),
    duration: Date.now() - start,
    command: (profile === 'isolated' ? 'QuickJS test ' : 'vitest run ') + path,
    log: stripVTControlCharacters(outcome.log)
      .replace(/(authorization|api[_-]?key|token|password)\s*[:=]\s*[^\r\n]+/gi, '$1 [已隐藏]')
      .slice(0, 16384),
  }
}
