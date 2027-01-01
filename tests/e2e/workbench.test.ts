import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createModel } from '../../packages/runtime/src/domain/models'
import { withDesktop } from './desktop'

test('工作台 · 打开本地目录、隔离复现与修订、重新授权、审查写回和反向差异', async () => {
  const root = mkdtempSync(join(tmpdir(), 'faber-work-'))
  const source = join(root, 'sum.ts')
  const initial = '// user edit\r\nexport const add = (n:number) => n+1\r\n'
  writeFileSync(source, initial)
  writeFileSync(
    join(root, 'sum.test.ts'),
    "import {add} from './sum'; test('计算',()=>{if(add(1)!==3) throw Error('bad sum')})",
  )
  writeFileSync(join(root, '.env'), 'NEVER_SEND')
  const requests: string[] = []
  const calls = [
    ['search', { query: 'add' }],
    ['read', { path: 'sum.ts' }],
    ['runCheck', { path: 'sum.test.ts', profile: 'isolated' }],
    [
      'proposeEdits',
      {
        edits: [
          { path: 'sum.ts', before: 'n+1', after: 'n+2' },
          { path: 'CHANGE.md', create: true, before: '', after: 'explanation' },
        ],
      },
    ],
    ['runCheck', { path: 'sum.test.ts', profile: 'isolated' }],
  ] as const
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const b of req) body += b
    const call = calls[requests.length]
    requests.push(body)
    const message = call
      ? {
          tool_calls: [
            {
              id: `tool${requests.length}`,
              type: 'function',
              function: { name: call[0], arguments: JSON.stringify(call[1]) },
            },
          ],
        }
      : { content: '候选修改已准备好。' }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        choices: [{ message, finish_reason: call ? 'tool_calls' : 'stop' }],
        usage: { total_tokens: 300 },
      }),
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error()
    const url = `http://127.0.0.1:${address.port}/v1`
    await withDesktop(
      async (page, app) => {
        const model = createModel('gpt-4o', 'manual')
        model.contextWindow = 65536
        await page.evaluate(
          async ({ model, url }) => {
            const send = window.agent.models
            if (!send) throw Error('模型接口不可用')
            const id = crypto.randomUUID()
            const saved = await send({
              type: 'saveConnection',
              revision: 0,
              connection: {
                id,
                name: 'work',
                providerId: 'custom',
                protocol: 'chat',
                baseUrl: url,
                enabled: true,
              },
            })
            if (saved.kind !== 'catalog') throw Error()
            const revision = saved.catalog.connections.find((c) => c.id === id)?.revision
            if (!revision) throw Error('未创建模型连接')
            await send({ type: 'saveModel', id, revision, model })
            await send({ type: 'setDefault', modelId: model.id })
          },
          { model, url },
        )
        await page.reload()
        await app.evaluate(({ dialog }, root) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
          dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
        }, root)
        const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
        await click('编程工作台').catch(async (e) => {
          throw Error(`${String(e)} ${await page.locator('body').innerText()}`)
        })
        await click('打开文件夹')
        await page.getByText('修改', { exact: true }).click()
        await page.getByLabel('任务目标').fill('修复计算错误，先给我看差异')
        await click('开始任务')
        await page
          .getByText('候选修改已准备好。')
          .first()
          .waitFor({ timeout: 10000 })
          .catch(async (e) => {
            throw Error(`${String(e)} requests ${requests.length} ${await page.locator('main').innerText()}`)
          })
        expect(requests).toHaveLength(6)
        expect(requests[3]).toContain('bad sum')
        expect(requests[5]).toContain('passed')
        expect(requests.join()).not.toContain('NEVER_SEND')
        expect(readFileSync(source, 'utf8')).toBe(initial)
        await page.getByRole('tab', { name: '检查 1' }).click()
        await page.getByText(/通过 · 1 项/).waitFor()
        await page.getByRole('tab', { name: '变更 2' }).click()
        await page.getByText(/修改 · sum.ts/).waitFor()
        await page.setViewportSize({ width: 820, height: 620 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      },
      async (page, app) => {
        const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
        await app.evaluate(({ dialog }, root) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
          dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
        }, root)
        await page.getByRole('heading', { name: '编程工作台' }).waitFor()
        await click('重新授权目录')
        await click('接受此版本')
        await click('核对并应用')
        await page.getByText('已写入 2 / 2', { exact: true }).waitFor()
        expect(readFileSync(source, 'utf8')).toBe(initial.replace('n+1', 'n+2'))
        expect(readFileSync(join(root, 'CHANGE.md'), 'utf8')).toBe('explanation')
        await click('生成反向差异')
        await page.getByText(/反向差异 v2/).waitFor()
        await click('接受此版本')
        await click('核对并应用')
        await page.getByText('已写入 2 / 2', { exact: true }).waitFor()
        expect(readFileSync(source, 'utf8')).toBe(initial)
        expect(() => readFileSync(join(root, 'CHANGE.md'))).toThrow()
        expect(requests).toHaveLength(6)
      },
    )
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
}, 50000)
