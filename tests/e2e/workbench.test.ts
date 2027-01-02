import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createModel } from '../../packages/runtime/src/domain/models'
import { withDesktop } from './desktop'

test('同一会话完成问答、直接写入、隔离检查、追问和重启回放', async () => {
  const root = mkdtempSync(join(tmpdir(), 'faber-work-'))
  const source = join(root, 'sum.ts')
  const initial = '// user edit\r\nexport const add = (n:number) => n+1\r\n'
  writeFileSync(source, initial)
  writeFileSync(join(root, 'README.md'), '# Sum\n\n用于演示加法和自动化测试。')
  writeFileSync(join(root, 'package.json'), '{"name":"sum-demo","private":true}')
  writeFileSync(
    join(root, 'sum.test.ts'),
    "import {add} from './sum'; test('计算',()=>{if(add(1)!==3) throw Error('bad sum')})",
  )
  writeFileSync(join(root, '.hidden'), 'NEVER_SEND')
  const requests: string[] = []
  const calls = [
    ['search', { query: 'add' }],
    ['read', { path: 'sum.ts' }],
    ['runCheck', { path: 'sum.test.ts', profile: 'isolated' }],
    [
      'editFiles',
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
    const call =
      requests.length === 7
        ? ['read', { path: 'sum.ts' }]
        : requests.length === 8 && process.platform === 'win32'
          ? ['runCommand', { command: 'echo verified>built.txt' }]
          : calls[requests.length - 1]
    requests.push(body)
    const message = call
      ? {
          content: requests.length === 2 ? '我先查看源码。' : undefined,
          tool_calls: [
            {
              id: `tool${requests.length}`,
              type: 'function',
              function: { name: call[0], arguments: JSON.stringify(call[1]) },
            },
          ],
        }
      : {
          content:
            requests.length === 1
              ? '先确认预期结果。'
              : requests.length === 7
                ? '已修复加法。'
                : '已核对说明。',
        }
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
          dialog.showMessageBox = async (...args: unknown[]) => {
            const { message } = args.at(-1) as { message: string }
            return { response: /独立副本运行检查|写回|撤销/.test(message) ? 1 : 0, checkboxChecked: false }
          }
        }, root)
        const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
        const editor = page.getByRole('textbox', { name: '聊天输入框' })
        expect(await page.getByRole('button', { name: '编程工作台' }).count()).toBe(0)
        await click('选择会话项目')
        await page.getByText('新建项目…', { exact: true }).click()
        await page.getByRole('button', { name: '项目目录选项' }).waitFor()
        await editor.fill('/version')
        await editor.press('Enter')
        await page
          .getByRole('article')
          .getByText(/Faber v/)
          .waitFor()
        for (const name of [
          '更改会话项目',
          '项目目录选项',
          '本地命令',
          '验收',
          '上下文设置',
          '打开模型设置',
        ]) {
          expect(await page.getByRole('button', { name, exact: true }).count()).toBe(0)
        }
        await page.getByRole('button', { name: '添加文件' }).waitFor()
        await page.getByRole('button', { name: '选择执行权限' }).waitFor()
        await editor.fill('修复问题前应该先做什么？')
        await click('发送')
        await page.getByText('先确认预期结果。').waitFor()
        const raw = requests[0]
        if (!raw) throw Error('缺少首个模型请求')
        const first = JSON.parse(raw)
        const body = first.messages.at(-1).content as string
        expect(body).toContain(root)
        expect(body).not.toContain('sum-demo')
        expect(body).not.toContain('用于演示加法和自动化测试')
        expect(requests[0]).not.toContain('NEVER_SEND')
        await editor.fill('修复加法并测试')
        await click('发送')
        await page
          .getByText(/已修复加法/)
          .first()
          .waitFor({ timeout: 12000 })
        expect(readFileSync(source, 'utf8')).toBe(initial.replace('n+1', 'n+2'))
        expect(readFileSync(join(root, 'CHANGE.md'), 'utf8')).toBe('explanation')
        expect(requests[6]).toContain('passed')
        expect(requests.join('')).not.toContain('NEVER_SEND')
        expect(await page.getByText(/接受此版本|核对并应用|继续候选/).count()).toBe(0)
        await editor.fill('说明变化并运行验证命令')
        await click('发送')
        await page
          .getByText(/已核对说明。/)
          .first()
          .waitFor({ timeout: 20000 })
        if (process.platform === 'win32')
          expect(readFileSync(join(root, 'built.txt'), 'utf8').trim()).toBe('verified')
        expect(requests[7]).toContain('修复加法并测试')
      },
      async (page) => {
        await page
          .getByText(/已修复加法/)
          .first()
          .waitFor()
        const article = page.getByRole('article').filter({ hasText: '修复加法并测试' })
        await article.locator('summary').filter({ hasText: '已修改 2 个文件' }).first().click()
        await article.locator('details[open] summary').filter({ hasText: 'sum.ts' }).first().click()
        await article.locator('pre').filter({ hasText: 'n+2' }).first().waitFor()
        expect(readFileSync(source, 'utf8')).toContain('n+2')
      },
    )
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
}, 50000)
