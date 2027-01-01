// This program is passed to the pinned container as an argument, never evaluated by the host.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process')
const { files, path: target } = JSON.parse(fs.readFileSync(0, 'utf8'))
function end(result, log, tests = 0) {
  process.stdout.write(JSON.stringify({ result, tests, log: String(log).slice(0, 8000) }))
  process.exitCode = result === 'passed' ? 0 : 1
}
try {
  for (const [file, text] of files) {
    if (!path.resolve(file).startsWith('/work/') || file.startsWith('node_modules/')) throw Error()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text, { flag: 'wx' })
  }
  if (
    fs.readFileSync('package-lock.json', 'utf8') !== fs.readFileSync('/opt/faber/package-lock.json', 'utf8')
  )
    throw Error()
  fs.symlinkSync('/opt/faber/node_modules', 'node_modules', 'dir')
  const result = cp.spawnSync(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', target, '--maxWorkers=1', '--reporter=json'],
    {
      encoding: 'utf8',
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp', CI: '1' },
      timeout: 50000,
      maxBuffer: 1024 * 1024,
    },
  )
  if (result.error?.code === 'ETIMEDOUT') end('timeout', 'Vitest 超过 50 秒时限')
  else
    try {
      const report = JSON.parse(result.stdout)
      const suite = report.testResults.find((s) => s.name === path.resolve(target))
      const passed = suite?.assertionResults.filter((a) => a.status === 'passed').length ?? 0
      if (result.status !== 0 || !report.success) end('failed', result.stdout || result.stderr, passed)
      else if (!passed) end('empty', '目标套件未运行任何测试')
      else end('passed', target + ' · ' + passed + ' 项通过', passed)
    } catch {
      end('failed', result.stderr || '没有有效的测试报告')
    }
} catch {
  end('unavailable', '项目锁文件与预制环境不一致或副本创建失败')
}
