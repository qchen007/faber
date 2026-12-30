import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { expect, test } from 'vitest'
import { withDesktop } from './desktop'

const token = 'faber-test-key-1234567'
async function approve(app: ElectronApplication, response: number) {
  await app.evaluate(({ dialog }, choice) => {
    dialog.showMessageBox = async () => ({ response: choice, checkboxChecked: false })
  }, response)
}

async function configure(page: Page, url: string) {
  const button = (name: string) => page.getByRole('button', { name: new RegExp(name) })
  await page.getByTitle('打开模型设置').click()
  await page.getByRole('heading', { name: '服务商' }).waitFor()
  await button('添加连接').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('连接名称').fill('本地测试')
  await dialog.getByLabel('服务地址').fill(url)
  await dialog.getByLabel('API Key').fill(token)
  await dialog.getByRole('button', { name: '测试连接' }).click()
  await page.getByText(/模型列表接口可用/).waitFor()
  await dialog.getByRole('button', { name: '保存连接' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await button('获取模型').click()
  const toggle = page.getByRole('switch', { name: '启用模型 local-tiny' })
  await toggle.click()
  await expect.poll(() => toggle.getAttribute('aria-checked')).toBe('true')
  await button('配置模型 local-tiny').click()
  await dialog.getByRole('spinbutton', { name: '最大输出 Token' }).fill('48')
  await dialog.getByRole('spinbutton', { name: '温度 Temperature' }).fill('0.2')
  await dialog.getByRole('button', { name: '保存模型' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('combobox', { name: '默认对话模型' }).click()
  await page.getByRole('option', { name: /local-tiny/ }).click()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await page.getByRole('button', { name: 'local-tiny', exact: true }).waitFor()
}

test('从配置到授权、增量显示、取消与重启，密钥不进入配置和历史', async () => {
  const requests: unknown[] = []
  let release: (() => void) | undefined
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end()
      return
    }
    if (req.url === '/v1/models') {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ data: [{ id: 'local-tiny' }] }))
      return
    }
    if (req.url !== '/v1/chat/completions') {
      res.writeHead(404).end()
      return
    }
    let text = ''
    for await (const part of req) text += part
    requests.push(JSON.parse(text))
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"正在生成"}}]}\n\n')
    await new Promise<void>((resolve) => {
      release = resolve
      res.on('close', resolve)
    })
    res.end('data: {"choices":[{"delta":{"content":"完毕"}}]}\n\ndata: [DONE]\n\n')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw Error()
  try {
    await withDesktop(
      async (page, app) => {
        await configure(page, `http://127.0.0.1:${address.port}/v1`)
        const directory = await app.evaluate(({ app }) => app.getPath('userData'))
        expect(readFileSync(join(directory, 'models.json'), 'utf8')).not.toContain(token)
        const files = readdirSync(join(directory, 'credentials'))
        expect(files).toHaveLength(1)
        expect(readFileSync(join(directory, 'credentials', files[0] ?? '')).includes(token)).toBe(false)
        await page.getByRole('button', { name: '新聊天', exact: true }).click()
        const editor = page.getByRole('textbox', { name: '聊天输入框' })
        const submit = async (text: string) => {
          await editor.fill(text)
          await editor.press('Enter')
        }
        await approve(app, 0)
        await submit('/help')
        await page
          .getByRole('log')
          .getByText(/\/version/)
          .first()
          .waitFor()
        await submit('/unknown')
        await page.getByText(/没有找到这条命令/).waitFor()
        await submit('只有本次输入')
        await page.getByText(/已拒绝发送/).waitFor()
        expect(requests).toHaveLength(0)
        await approve(app, 2)
        await page.getByRole('article').last().getByRole('button', { name: /重试/ }).click()
        await page.getByText('正在生成', { exact: true }).waitFor()
        await page.getByRole('button', { name: '新聊天', exact: true }).click()
        expect(await page.getByRole('log').count()).toBe(0)
        await page.getByRole('button', { name: '/help', exact: true }).click()
        await page.getByText('正在生成', { exact: true }).waitFor()
        await page.reload()
        await page.getByText('正在生成', { exact: true }).waitFor()
        release?.()
        await page.getByText('正在生成完毕', { exact: true }).waitFor()
        await page.getByRole('button', { name: /取消运行/ }).waitFor({ state: 'hidden' })
        expect(requests).toEqual([
          {
            model: 'local-tiny',
            stream: true,
            temperature: 0.2,
            max_tokens: 48,
            messages: [{ role: 'user', content: '只有本次输入' }],
          },
        ])
        await approve(app, 0)
        await submit('取消测试')
        await page.getByText('正在生成', { exact: true }).waitFor()
        await page.getByRole('button', { name: /取消运行/ }).click()
        await page.getByText('已取消运行。').waitFor()
        expect(requests).toHaveLength(2)
        const publicView = await page.evaluate(async () => [
          await window.agent.models?.({ type: 'list' }),
          await window.agent.request({ type: 'history' }),
        ])
        expect(JSON.stringify(publicView)).not.toContain(token)
      },
      async (page, app) => {
        await page.getByRole('button', { name: 'local-tiny', exact: true }).waitFor()
        await page.getByText('正在生成完毕', { exact: true }).waitFor()
        await page.getByTitle('打开模型设置').click()
        await page.getByRole('button', { name: '撤销聊天授权' }).click()
        await page.getByRole('button', { name: '撤销聊天授权' }).waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: '测试连接' }).click()
        await page.getByText(/模型列表接口可用/).waitFor()
        await page.getByRole('button', { name: '删除连接' }).click()
        await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click()
        await page.getByRole('button', { name: '删除连接' }).waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: '返回', exact: true }).click()
        await page.getByText('本地命令模式', { exact: true }).waitFor()
        const directory = await app.evaluate(({ app }) => app.getPath('userData'))
        expect(readdirSync(join(directory, 'credentials'))).toEqual([])
      },
    )
  } finally {
    release?.()
    server.closeAllConnections()
    server.close()
  }
}, 45000)

test('手动添加推理模型，窄窗口可编辑参数并切回本地模式', async () => {
  await withDesktop(async (page) => {
    await page.setViewportSize({ width: 787, height: 526 })
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('tab', { name: '模型' }).click()
    await page.getByRole('button', { name: /DeepSeek/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('API Key').fill('test-only-no-network')
    await dialog.getByRole('checkbox', { name: '凭据仅本次运行有效' }).check()
    await dialog.getByRole('button', { name: '保存连接' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: /添加模型/ }).click()
    await dialog.getByLabel('模型 ID').fill('deepseek-reasoner')
    await dialog.getByRole('combobox', { name: '思考模式' }).click()
    await page.getByRole('option', { name: '开启' }).click()
    expect(await dialog.getByRole('spinbutton', { name: '温度 Temperature' }).count()).toBe(0)
    await dialog.getByRole('button', { name: '保存模型' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('combobox', { name: '默认对话模型' }).click()
    await page.getByRole('option', { name: /deepseek-reasoner/ }).click()
    await page.getByText('默认', { exact: true }).waitFor()
    await page.getByRole('switch', { name: '启用模型 deepseek-reasoner' }).click()
    await dialog.getByRole('button', { name: '确定' }).click()
    await page.getByText('默认', { exact: true }).waitFor({ state: 'hidden' })
    expect(await page.getByRole('tabpanel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.getByRole('button', { name: '返回', exact: true }).click()
    await page.getByText('本地命令模式', { exact: true }).waitFor()
  })
})
