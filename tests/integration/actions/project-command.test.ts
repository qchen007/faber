import { expect, test } from 'vitest'
import { mkdtemp, writeFile, readFile, rm, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCommand } from '../../../packages/adapters/sandbox/runners/command'

test.skipIf(process.platform !== 'win32')(
  'Windows 项目安装、测试、构建与子进程隔离',
  async () => {
    const base = await mkdtemp(join(tmpdir(), 'faber-boundary-'))
    const root = join(base, 'repo'),
      outside = join(base, 'guard.txt')
    try {
      await mkdir(root)
      await mkdir(join(root, 'dep'))
      await writeFile(outside, 'unchanged')
      await symlink(base, join(root, 'external'), 'junction')
      await writeFile(
        join(root, 'dep', 'package.json'),
        JSON.stringify({ name: 'local-lib', version: '1.0.0', main: 'index.js' }),
      )
      await writeFile(join(root, 'dep', 'index.js'), 'module.exports = 42')
      await writeFile(
        join(root, 'package.json'),
        JSON.stringify({
          name: 'fixture',
          version: '1.0.0',
          scripts: { test: 'node test.cjs', build: 'node build.cjs' },
          dependencies: { 'local-lib': 'file:dep' },
        }),
      )
      await writeFile(
        join(root, 'test.cjs'),
        "const assert=require('node:assert/strict');assert.equal(require('local-lib'),42);assert.equal(require('node:fs').existsSync('external'),false);assert.throws(()=>require('node:fs').writeFileSync(" +
          JSON.stringify(outside) +
          ",'changed'), /EPERM|EACCES/)",
      )
      await writeFile(join(root, 'build.cjs'), "require('node:fs').writeFileSync('result.txt','built')")
      const install =
        process.env.FABER_TEST_NETWORK === '1'
          ? 'npm install tinyrainbow@3.2.1 --registry=https://registry.npmjs.org --ignore-scripts --install-links --fetch-retries=0'
          : 'npm install --install-links --offline'
      const result = await runCommand(
        install + ' && npm test && npm run build',
        root,
        'project',
        AbortSignal.timeout(80000),
        async () => {},
      )
      expect(result.code, result.output).toBe(0)
      expect(await readFile(join(root, 'result.txt'), 'utf8')).toBe('built')
      expect(await readFile(join(root, 'node_modules/local-lib/index.js'), 'utf8')).toContain('42')
      expect(await readFile(outside, 'utf8')).toBe('unchanged')
      if (process.env.FABER_TEST_NETWORK === '1') {
        const installed = JSON.parse(
          await readFile(join(root, 'node_modules/tinyrainbow/package.json'), 'utf8'),
        )
        expect(installed.version).toBe('3.2.1')
      }
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  },
  90000,
)

test('系统命令在指定目录工作，取消后终止进程树', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'faber-full-command-'))
  const child = join(dir, 'child.cjs'),
    marker = join(dir, 'running.txt')
  try {
    await writeFile(
      child,
      "require('node:fs').writeFileSync('running.txt',String(process.pid));setInterval(()=>{},1000)",
    )
    const controller = new AbortController()
    const task = runCommand('node child.cjs', dir, 'full', controller.signal, async () => {})
    const done = expect(task).rejects.toThrow('命令中断')
    try {
      await expect
        .poll(() => readFile(marker, 'utf8').catch(() => ''), { interval: 70, timeout: 8000 })
        .not.toBe('')
    } finally {
      controller.abort()
    }
    await done
    const pid = Number(await readFile(marker, 'utf8'))
    expect(pid).toBeGreaterThan(0)
    await expect
      .poll(() => {
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      })
      .toBe(false)
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}, 15000)
