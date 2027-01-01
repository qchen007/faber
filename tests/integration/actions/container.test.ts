import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { projectCheck } from '../../../packages/adapters/sandbox/runners/project'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))
afterEach(() => {
  vi.unstubAllEnvs()
  spawn.mockReset()
})
function child() {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  })
}

function start() {
  const bin = resolve('fixture', 'docker')
  const image = 'sha256:' + 'd'.repeat(64)
  vi.stubEnv('FABER_DOCKER_PATH', bin)
  vi.stubEnv('FABER_VITEST_IMAGE', image)
  vi.stubEnv('DOCKER_HOST', 'tcp://disallowed.invalid')
  vi.stubEnv('PRIVATE_SECRET', 'do-not-copy')
  const process = child()
  spawn.mockReturnValueOnce(process).mockReturnValueOnce(child())
  const controller = new AbortController()
  const result = projectCheck(
    {
      path: 'src/main.test.ts',
      files: new Map([
        ['src/main.test.ts', 'demo'],
        ['package-lock.json', '{}'],
      ]),
      changeId: null,
      digest: 'a'.repeat(64),
      profile: 'vitest',
    },
    controller.signal,
  )
  return { process, controller, result, image, bin }
}

test('W4 Docker 只访问本地守护进程，不向容器挂载工作树、传递凭据或拉取镜像', async () => {
  const { process, result, image, bin } = start()
  const [path, args, options] = spawn.mock.calls[0]!
  expect(path).toBe(bin)
  expect(args).toEqual(
    expect.arrayContaining([
      '--host',
      '--read-only',
      '--network=none',
      '--cap-drop=ALL',
      '--pull=never',
      '--user=1000:1000',
      image,
    ]),
  )
  expect(args[1]).toMatch(/^(unix|npipe):/)
  expect(args).not.toContain('--mount')
  expect(options.env).not.toHaveProperty('DOCKER_HOST')
  expect(options.env).not.toHaveProperty('PRIVATE_SECRET')
  expect(JSON.parse(process.stdin.read().toString()).files).toContainEqual(['src/main.test.ts', 'demo'])
  process.stdout.write(JSON.stringify({ result: 'passed', tests: 7, log: 'secret token=private-value' }))
  process.emit('close', 0)
  expect(await result).toMatchObject({
    result: 'passed',
    tests: 7,
    exitCode: 0,
    log: expect.not.stringContaining('private-value'),
  })
})
test.each([
  [1, 2],
  [0, 0],
])('W4 不采信退出码 %d 与测试计数 %d 冲突的报告', async (exit, tests) => {
  const { process, result } = start()
  process.stdout.write(JSON.stringify({ result: 'passed', tests, log: 'bad' }))
  process.emit('close', exit)
  expect((await result).result).toBe('unavailable')
})
test('W4 终止请求只清理该次容器', async () => {
  const { process, result, controller } = start()
  const args = spawn.mock.calls[0]![1]
  controller.abort()
  expect((await result).result).toBe('cancelled')
  expect(process.kill).toHaveBeenCalledOnce()
  expect(spawn.mock.calls[1]![1]).toEqual(['--host', args[1], 'rm', '-f', args[args.indexOf('--name') + 1]])
})
