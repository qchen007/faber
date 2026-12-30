import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { createModel } from '../../../packages/runtime/src/domain/models'
import { withDesktop } from '../desktop'

test.each(['full', 'partial', 'required-denied', 'invalid-citation', 'program'])(
  'T16/T17/T19 真实桌面进程与本地模型协议 %s',
  async (scenario) => {
    const partial = scenario === 'partial'
    const program = scenario === 'program'
    const refuse = partial || scenario === 'required-denied'
    const received: string[] = []
    const server = createServer(async (req, res) => {
      let body = ''
      for await (const part of req) body += part
      received.push(body)
      const coding = [
        { name: 'workspace_readText', args: { source: 'A' } },
        { name: 'workspace_applyPatch', args: { source: 'A', before: 'let x = 1', after: 'let x = 42' } },
        { name: 'checks_run', args: { source: 'A', check: 'javascript-syntax' } },
      ][received.length - 1]
      const tools = program ? !!coding : received.length === 1
      const message = program
        ? coding
          ? {
              tool_calls: [
                {
                  id: 'step' + received.length,
                  type: 'function',
                  function: { name: coding.name, arguments: JSON.stringify(coding.args) },
                },
              ],
            }
          : { content: 'done' }
        : tools
          ? {
              tool_calls: ['A', 'B'].map((source, i) => ({
                id: 'call' + i,
                type: 'function',
                function: {
                  name: 'workspace_readText',
                  arguments: JSON.stringify({ source, startLine: i ? 12 : 1 }),
                },
              })),
            }
          : {
              content:
                scenario === 'invalid-citation'
                  ? '伪造引用 [A:100-105]'
                  : '本周交付 [A:1-40]' + (partial ? '' : '，风险 [B:12-28]'),
            }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          choices: [{ message, finish_reason: tools ? 'tool_calls' : 'stop' }],
          usage: { total_tokens: 350 },
        }),
      )
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    try {
      const addr = server.address()
      if (!addr || typeof addr === 'string') throw Error()
      await withDesktop(
        async (page, app) => {
          const model = createModel('gpt-4o', 'manual')
          model.contextWindow = 32768
          const url = 'http://127.0.0.1:' + addr.port + '/v1'
          await page.evaluate(
            async ({ model, url }) => {
              const send = window.agent.models!
              const id = crypto.randomUUID()
              const saved = await send({
                type: 'saveConnection',
                revision: 0,
                connection: {
                  id,
                  name: 'local-agent',
                  providerId: 'custom',
                  protocol: 'chat',
                  baseUrl: url,
                  enabled: true,
                },
              })
              if (saved.kind !== 'catalog') throw Error('connection')
              const revision = saved.catalog.connections.find((c) => c.id === id)!.revision
              const r = await send({ type: 'saveModel', id, revision, model })
              if (r.kind !== 'catalog') throw Error('model')
              await send({ type: 'setDefault', modelId: model.id })
            },
            { model, url },
          )
          await page.reload()
          const target = join(await app.evaluate(({ app }) => app.getPath('userData')), 'report.md')
          const script = join(await app.evaluate(({ app }) => app.getPath('userData')), 'test.js')
          if (program) writeFileSync(script, 'let x = 1;')
          await app.evaluate(
            ({ dialog }, { paths, partial, target }) => {
              dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths })
              dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
              dialog.showMessageBox = async (...args: unknown[]) => {
                const opts = args.at(-1) as { message: string }
                return { response: partial && opts.message.includes('[B:') ? 0 : 1, checkboxChecked: false }
              }
            },
            {
              paths: program
                ? [script]
                : ['A', 'B'].map((id) => resolve('tests/fixtures/agent/' + id + '.txt')),
              partial: refuse,
              target,
            },
          )
          await page.getByRole('button', { name: 'Agent 资料' }).click()
          if (program) {
            await page.getByText('申请修改文件').click()
            await page.getByText('检查 JS 语法').click()
            const editor = page.getByRole('textbox', { name: '聊天输入框' })
            await editor.fill('把 x 改为 42，再检查语法')
            await editor.press('Enter')
            await page
              .getByText(/JS 语法检查通过/)
              .first()
              .waitFor({ timeout: 4000 })
              .catch(async (error) => {
                throw new Error(String(error) + ' · ' + (await page.locator('article').last().innerText()))
              })
            expect(readFileSync(script, 'utf8')).toBe('let x = 42;')
            expect(received).toHaveLength(4)
            return
          }
          await page.getByText('A · A.txt').waitFor()
          if (partial) await page.getByText('允许部分结果').click()
          const input = page.getByRole('textbox', { name: '聊天输入框' })
          await input.fill('生成带出处的周报')
          await input.press('Enter')
          if (scenario === 'required-denied' || scenario === 'invalid-citation') {
            await page.getByRole('button', { name: '重新选取资料并重试' }).waitFor()
            expect(received).toHaveLength(refuse ? 1 : 3)
            expect(await page.getByRole('button', { name: '查看与修订草稿' }).count()).toBe(0)
            return
          }
          await expect.poll(() => received.length, { timeout: 5000 }).toBe(2)
          expect(received[1]).toContain('A_ONLY')
          expect(received[1]!.includes('B_ONLY')).toBe(!partial)
          expect(received.join('')).not.toContain('A.txt')
          const draft = page.getByRole('button', { name: '查看与修订草稿' })
          await draft.waitFor({ timeout: 3000 }).catch(async (error) => {
            throw new Error(String(error) + ' · ' + (await page.locator('article').last().innerText()))
          })
          await page.reload()
          await page
            .getByText(/本周交付/)
            .first()
            .waitFor()
          await draft.click()
          const editor = page.getByLabel('草稿内容')
          await editor.fill('已编辑 ' + (await editor.inputValue()))
          await page.getByRole('button', { name: '保存新版本' }).click()
          await page.getByText('版本 2 ·', { exact: false }).first().waitFor()
          await page.getByRole('button', { name: '导出所选版本' }).click()
          await page
            .getByText(/已导出版本 2/)
            .first()
            .waitFor()
          expect(readFileSync(target, 'utf8')).toContain('已编辑')
          expect(received).toHaveLength(2)
        },
        undefined,
        true,
      )
    } finally {
      server.closeAllConnections()
      server.close()
    }
  },
  45000,
)
