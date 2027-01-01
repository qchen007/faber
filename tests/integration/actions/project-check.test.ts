import { expect, test } from 'vitest'
import { projectCheck } from '../../../packages/adapters/sandbox/runners/project'

function run(test: string, value = 1, signal = new AbortController().signal, timeout?: number) {
  return projectCheck(
    {
      path: 'src/add.test.ts',
      profile: 'isolated',
      changeId: null,
      digest: 'a'.repeat(64),
      files: new Map([
        ['src/add.test.ts', test],
        ['src/add.ts', 'export const add=(x:number)=>x+' + value],
      ]),
    },
    signal,
    timeout,
  )
}
test('隔离环境使用指定副本中的 TS 依赖，先失败再通过，空套件不能通过', async () => {
  const code = "import { add } from './add'; test('sum',()=>{if(add(1)!==3)throw Error('sum failed')})"
  expect(await run(code)).toMatchObject({
    result: 'failed',
    tests: 1,
    log: expect.stringContaining('sum failed'),
  })
  expect(await run(code, 2)).toMatchObject({ result: 'passed', tests: 1, exitCode: 0 })
  expect(await run('export const x=0')).toMatchObject({ result: 'empty' })
  const vitest = await projectCheck(
    {
      profile: 'vitest',
      path: 'a.test.ts',
      digest: 'a'.repeat(64),
      changeId: null,
      files: new Map([['a.test.ts', 'throw Error()']]),
    },
    new AbortController().signal,
  )
  expect(vitest).toMatchObject({ result: 'unavailable', tests: 0, exitCode: null })
})
test('隔离检查无进程、文件或网络权限，拒绝未知依赖和异步空跑', async () => {
  expect(
    await run(
      "test('env',()=>{if(typeof process!=='undefined'||typeof fetch!=='undefined'||typeof require!=='undefined')throw Error()})",
    ),
  ).toMatchObject({ result: 'passed' })
  expect(await run("import 'node:fs'")).toMatchObject({ result: 'unavailable' })
  expect(await run("test('async',async()=>{})")).toMatchObject({ result: 'failed' })
  expect(await run('while(true){}', 1, undefined, 250)).toMatchObject({ result: 'timeout' })
  const control = new AbortController()
  const promise = run('while(true){}', 1, control.signal)
  control.abort()
  expect(await promise).toMatchObject({ result: 'cancelled' })
})
