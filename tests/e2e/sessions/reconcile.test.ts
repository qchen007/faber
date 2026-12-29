import type { ProtocolCommand } from '@faber/protocol'
import type { AgentBridge } from '@faber/sdk'
import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('超时切换聊天后核对原请求，保留两处编辑，空目录仍能阅读历史', async () => {
  await withDesktop(async (desktop, app) => {
    const url = desktop.url()
    // Load the same built UI in a separate test window. Only the test bridge drops replies.
    const created = app.waitForEvent('window', { timeout: 6000 })
    await app.evaluate(async ({ BrowserWindow }) => {
      const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
      await window.loadURL('about:blank')
    })
    const page = await created
    page.setDefaultTimeout(6000)
    const requests: string[] = []
    let emptyCatalog = false

    await page.exposeFunction('testRequest', async (command: ProtocolCommand) => {
      if (page.url() !== url) throw new Error('非测试页面')
      const response = await desktop.evaluate((command) => window.agent.request(command), command)
      if (command.type === 'start' && response.kind === 'entry') {
        requests.push(command.requestId)
        if (requests.length === 1) return { kind: 'error', code: 'TIMEOUT', message: '首次响应丢失' }
      }
      if (emptyCatalog && response.kind === 'description') return { ...response, commands: [] }
      return response
    })
    await page.addInitScript(() => {
      const bridge = window as unknown as { testRequest: AgentBridge['request'] }
      window.agent = { request: (command) => bridge.testRequest(command) }
    })
    await page.goto(url)
    await page.getByText('本地命令模式').waitFor()
    const input = page.getByRole('textbox', { name: '聊天输入框' })
    const text = '/skill create 核对'
    await input.fill(text)
    await input.press('Enter')
    const check = page.getByRole('button', { name: '核对原请求' })
    await check.waitFor()
    expect(await input.inputValue()).toBe(text)
    await input.fill('继续输入')
    await input.fill(text)
    await page.getByRole('button', { name: '新聊天', exact: true }).click()
    await input.fill('新会话输入')
    await check.click()
    await check.waitFor({ state: 'hidden' })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toBe(requests[0])
    expect(await input.inputValue()).toBe('新会话输入')
    await page.getByRole('button', { name: text, exact: true }).click()
    await page.getByRole('button', { name: '查看与修订草稿' }).waitFor()
    expect(await input.inputValue()).toBe(text)
    const history = await desktop.evaluate(() => window.agent.request({ type: 'history' }))
    expect(history.kind === 'history' && history.entries).toHaveLength(1)
    const index = await desktop.evaluate(() => window.agent.request({ type: 'workspace' }))
    expect(index.kind === 'workspace' && index.workspace.drafts).toHaveLength(1)

    emptyCatalog = true
    await page.reload()
    await page.getByText('暂无可用命令').waitFor()
    await page
      .getByRole('article')
      .getByText(/技能草稿/)
      .waitFor()
    await input.fill('/version')
    expect(await page.getByRole('button', { name: '发送', exact: true }).isDisabled()).toBe(true)
    await page.close()
  })
})
