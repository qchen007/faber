// Only trusted bootstrap code runs in Node. The project has no Node, timers, I/O or network bindings.
const { workerData: data, parentPort } = require('node:worker_threads')
const { stripTypeScriptTypes } = require('node:module')
const { newQuickJSWASMModuleFromVariant } = require(data.core)
const variant = require(data.variant).default

async function run() {
  const module = await newQuickJSWASMModuleFromVariant(variant)
  const vm = module.newContext()
  vm.runtime.setMemoryLimit(24 * 1024 * 1024)
  vm.runtime.setMaxStackSize(512 * 1024)
  vm.runtime.setInterruptHandler(() => Date.now() > data.deadline)
  let tests = 0,
    failures = 0,
    missing = false,
    log = ''
  function source(name) {
    if (name === 'faber:test') return 'export const test = globalThis.test'
    const path = [name, name + '.ts', name + '.js', name + '.mjs'].find((p) => data.files.has(p))
    if (!path || !/\.(?:js|ts|mjs|mts)$/.test(path)) {
      missing = true
      throw Error('未提供依赖 ' + name)
    }
    const text = data.files.get(path)
    return path.endsWith('ts') ? stripTypeScriptTypes(text) : text
  }
  function errorText(e) {
    const err = vm.dump(e)
    return String(err?.message ?? err).slice(0, 500)
  }
  try {
    vm.runtime.setModuleLoader(source)
    const test = vm.newFunction('test', (name, fn) => {
      if (++tests > 500 || vm.typeof(fn) !== 'function' || vm.typeof(name) !== 'string')
        throw Error('无效的测试')
      const r = vm.callFunction(fn, vm.undefined)
      try {
        const label = vm.getString(name).slice(0, 150)
        if (r.error || vm.typeof(r.value) !== 'undefined') {
          failures++
          log = (
            '× ' +
            label +
            ' · ' +
            (r.error ? errorText(r.error) : '仅支持同步且无返回值的测试') +
            '\n' +
            log
          ).slice(0, 8192)
        } else if (log.length < 8192) log += '✓ ' + label + '\n'
      } finally {
        r.dispose()
      }
    })
    vm.setProp(vm.global, 'test', test)
    test.dispose()
    const result = vm.evalCode(source(data.path), data.path, { type: 'module' })
    try {
      if (result.error) {
        failures++
        log = errorText(result.error) + '\n' + log
      } else if (vm.getPromiseState(result.value).type !== 'fulfilled' || vm.runtime.hasPendingJob()) {
        failures++
        log = '异步模块不支持\n' + log
      }
    } finally {
      result.dispose()
    }
    return {
      tests,
      log: log || '未发现同步测试',
      result:
        Date.now() > data.deadline
          ? 'timeout'
          : missing
            ? 'unavailable'
            : failures
              ? 'failed'
              : tests
                ? 'passed'
                : 'empty',
    }
  } finally {
    vm.dispose()
  }
}
run().then(
  (r) => parentPort.postMessage(r),
  () => parentPort.postMessage({ tests: 0, result: 'failed', log: '无法解析模块或运行环境超限' }),
)
