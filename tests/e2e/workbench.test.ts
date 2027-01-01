import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createModel } from '../../packages/runtime/src/domain/models'
import { withDesktop } from './desktop'

test('同一会话完成问答、隔离复现与修订、追问、重启、审查写回和反向差异', async () => {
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
  const walkthrough = [
    ['list', {}],
    ['read', { path: 'README.md' }],
    ['read', { path: 'package.json' }],
    null,
    ['read', { path: 'sum.test.ts' }],
    ['runCheck', { path: 'sum.test.ts', profile: 'isolated' }],
  ] as const
  let resumeModel!: () => void
  const waiting = new Promise<void>((resolve) => {
    resumeModel = resolve
  })
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const b of req) body += b
    const call =
      requests.length >= 10
        ? walkthrough[requests.length - 10]
        : requests.length === 8
          ? (['read', { path: 'sum.ts' }] as const)
          : calls[requests.length - 1]
    requests.push(body)
    if (requests.length === 12) await waiting
    const message = call
      ? {
          content: requests.length === 11 ? '我先查看项目说明和运行配置。' : undefined,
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
            requests.length === 14
              ? '## Sum 项目介绍\n\n这是一个用 TypeScript 演示加法和自动化测试的小项目。'
              : requests.length === 17
                ? '加法测试没有通过。'
                : requests.length === 1
                  ? '先确认预期结果。'
                  : requests.length === 7
                    ? '候选修改已准备好。'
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
        await page
          .getByRole('article')
          .last()
          .locator('summary')
          .filter({ hasText: '已阅读 README.md 和 package.json' })
          .waitFor()
        expect(requests[0]).toContain('sum-demo')
        if (process.env.FABER_CAPTURE_UI)
          await page.locator('main footer').screenshot({ path: 'out/session-footer.png' })
        await editor.fill('修复计算错误，先给我看差异')
        await click('发送')
        await page
          .getByText('候选修改已准备好。')
          .first()
          .waitFor({ timeout: 10000 })
          .catch(async (e) => {
            throw Error(`${String(e)} requests ${requests.length} ${await page.locator('main').innerText()}`)
          })
        expect(requests).toHaveLength(7)
        expect(requests[1]).toContain('先确认预期结果。')
        expect(requests[4]).toContain('bad sum')
        expect(requests[6]).toContain('passed')
        expect(requests.join()).not.toContain('NEVER_SEND')
        expect(readFileSync(source, 'utf8')).toBe(initial)
        const article = page.getByRole('article').last()
        const activity = article.locator('details').filter({ hasText: '查看 Agent 输出' })
        const summary = activity.locator('summary')
        await expect.poll(() => summary.textContent()).toContain('拟修改 2 个文件 · 检查通过')
        expect(await activity.getAttribute('open')).toBeNull()
        expect(await article.innerText()).not.toMatch(/Token|工作区 ·|准备输入|模型请求|处理响应|已整理证据/)
        await article.getByText(/\+export const add/).waitFor()
        if (process.env.FABER_CAPTURE_UI) await article.screenshot({ path: 'out/activity-closed.png' })
        await summary.click()
        expect(await activity.getByRole('listitem').count()).toBe(7)
        expect(await activity.innerText()).toMatch(/搜索“add”/)
        expect(await activity.innerText()).toContain('第 1–3 行')
        expect(await activity.innerText()).toContain('未通过')
        expect(await activity.innerText()).not.toMatch(/工具调用|条记录|已核准|已完成 ·/)
        if (process.env.FABER_CAPTURE_UI) await activity.screenshot({ path: 'out/activity-open.png' })
        await activity.getByTitle('查看磁盘文件 sum.ts', { exact: true }).click()
        await page
          .getByRole('region', { name: '工作面板' })
          .getByText(/第 1 行/)
          .waitFor()
        await click('关闭面板')
        await activity.getByTitle('查看所在版本的差异 sum.ts').click()
        await page.getByRole('tab', { name: '变更 2' }).waitFor()
        await click('关闭面板')
        await summary.click()
        await click('检查记录')
        await page.getByRole('tab', { name: '检查 1' }).waitFor()
        await page.getByRole('heading', { name: /^通过 · 1 项/ }).waitFor()
        await click('查看变更')
        await page.getByRole('tab', { name: '变更 2' }).waitFor()
        await page.getByText(/修改 · sum.ts/).waitFor()
        const modelPicker = page.getByTitle('切换会话模型')
        expect(await modelPicker.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true)
        if (process.env.FABER_CAPTURE_UI)
          await page.locator('main footer').screenshot({ path: 'out/project-footer.png' })
        await page.getByTitle('引用此行到会话').first().click()
        expect(await editor.inputValue()).toContain('CHANGE.md:1')
        await click('关闭面板')
        await page.getByText(/继续候选 v1/).waitFor()
        await editor.fill('请核对刚才的说明')
        await click('发送')
        await page.getByText('已核对说明。').waitFor()
        expect(requests[7]).toContain('补充要求 请核对刚才的说明')
        expect(requests[7]).toContain('CHANGE.md')
        await click('另起任务')
        await click('选择执行权限')
        await page.getByText('仅可查看', { exact: true }).click()
        await editor.fill('解释磁盘上的实现')
        await click('发送')
        await page.getByText('已核对说明。').nth(1).waitFor()
        expect(requests[8]).not.toContain('proposeEdits')
        await click('源码证据')
        await page.getByRole('tab', { name: '证据 3' }).waitFor()
        await page.getByRole('button', { name: '查看任务详情', exact: true }).last().click()
        await click('查看变更')
        await page.getByText(/修改 · sum.ts/).waitFor()
        await page.setViewportSize({ width: 820, height: 620 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await click('关闭面板')
        const result = await page.evaluate(() => window.agent.request({ type: 'workspace' }))
        if (result.kind !== 'workspace') throw Error()
        expect(result.workspace.chats).toHaveLength(1)
        expect(result.workspace.chats[0]?.projectId).toBe(result.workspace.projects[0]?.id)
      },
      async (page, app) => {
        const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
        await app.evaluate(({ dialog }) => {
          dialog.showOpenDialog = async () => {
            throw new Error('重启后不应要求再次选择目录')
          }
          dialog.showMessageBox = async (...args: unknown[]) => {
            const { message } = args.at(-1) as { message: string }
            return { response: /独立副本运行检查|写回|撤销/.test(message) ? 1 : 0, checkboxChecked: false }
          }
        })
        await page.getByText('已核对说明。').nth(1).waitFor()
        await page.getByRole('textbox', { name: '聊天输入框' }).waitFor()
        const permission = page.getByRole('button', { name: '选择执行权限' })
        await expect.poll(() => permission.textContent()).toContain('仅可查看')
        await permission.click()
        await page.getByRole('menuitem', { name: '项目内修改' }).click()
        await expect.poll(() => permission.textContent()).toContain('项目内修改')
        await page.getByRole('button', { name: /在 faber-work-.* 中新建会话/ }).click()
        await page.getByRole('button', { name: '项目目录选项' }).waitFor()
        await page
          .getByRole('complementary')
          .getByRole('button', { name: '/version', exact: true })
          .first()
          .click()
        await page.getByRole('button', { name: '查看任务详情', exact: true }).last().click()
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
        expect(requests).toHaveLength(10)
        await page.getByRole('button', { name: /在 faber-work-.* 中新建会话/ }).click()
        const editor = page.getByRole('textbox', { name: '聊天输入框' })
        await editor.fill('项目介绍')
        await click('发送')
        const article = page.getByRole('article').last()
        await article.getByText('我先查看项目说明和运行配置。').waitFor()
        await article.getByText('已阅读 README.md 和 package.json').waitFor()
        expect(requests[10]).toContain('sum-demo')
        expect(requests[10]).toContain('自动化测试')
        expect(requests[10]).not.toContain('NEVER_SEND')
        await click('暂停运行')
        await article.getByText('已暂停', { exact: true }).waitFor()
        await click('继续运行')
        resumeModel()
        await article.getByRole('heading', { name: 'Sum 项目介绍' }).waitFor()
        const summary = article.locator('summary').filter({ hasText: '已阅读 README.md 和 package.json' })
        await summary.waitFor()
        expect(await article.innerText()).not.toContain('我先查看项目说明')
        expect(await article.locator('details[open]').count()).toBe(0)
        await summary.click()
        expect(await article.getByRole('listitem').count()).toBe(5)
        if (process.env.FABER_CAPTURE_UI) await article.screenshot({ path: 'out/activity-introduction.png' })
        await app.evaluate(({ dialog }) => {
          dialog.showMessageBox = async () =>
            new Promise((resolve) => {
              Object.assign(dialog, { approveCheck: () => resolve({ response: 1, checkboxChecked: false }) })
            })
        })
        await editor.fill('运行加法测试')
        await click('发送')
        await article.getByText(/等待授权 · .*sum.test.ts/).waitFor()
        await app.evaluate(({ dialog }) =>
          (dialog as typeof dialog & { approveCheck(): void }).approveCheck(),
        )
        await article.getByText('加法测试没有通过。').waitFor()
        await article
          .getByRole('alert')
          .getByText(/bad sum/)
          .waitFor()
        expect(await article.locator('details[open]').count()).toBe(0)
        if (process.env.FABER_CAPTURE_UI) await article.screenshot({ path: 'out/activity-failed.png' })
      },
    )
  } finally {
    resumeModel()
    server.closeAllConnections()
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
}, 50000)
