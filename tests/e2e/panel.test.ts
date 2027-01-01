import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { withDesktop } from './desktop'

test('新聊天 · 项目绑定与右侧多标签预览独立于发送和定时任务', async () => {
  const dir = await mkdtemp(resolve('out', 'panel-fixture-'))
  await writeFile(
    join(dir, 'README.md'),
    '# 订单趋势\n\n[查看查询](./orders.ts#L2)\n\n默认展示最近七天的订单。\n\n[本地预览](https://orders.test/overview)',
  )
  await writeFile(join(dir, 'orders.ts'), '// query\nexport const days = 7\n')
  await writeFile(join(dir, '.env'), 'not for preview')
  try {
    await withDesktop(async (page, app) => {
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const tab = (name: string) => page.getByRole('tab', { name, exact: true })
      const panel = page.getByRole('region', { name: '工作面板' })
      const editor = page.getByRole('textbox', { name: '聊天输入框' })
      await app.evaluate(({ dialog }, root) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
      }, dir)
      expect(await panel.count()).toBe(0)
      await button('选择会话项目').click()
      await page.getByText('打开文件夹为新项目…', { exact: true }).click()
      await button('选择执行权限').waitFor()
      if (process.env.FABER_CAPTURE_UI) await page.screenshot({ path: 'out/new-chat.png' })
      const workspace = await page.evaluate(() => window.agent.request({ type: 'workspace' }))
      if (workspace.kind !== 'workspace') throw Error('工作区读取失败')
      expect(workspace.workspace.chats).toHaveLength(0)
      expect(workspace.workspace.schedules).toHaveLength(0)
      await editor.fill('/version')
      await editor.press('Enter')
      await page
        .getByRole('article')
        .getByText(/Faber v/)
        .waitFor()
      expect(await button('选择会话项目').count()).toBe(0)
      await button('打开工作面板').click()
      await button('最大化面板').click()
      await panel.getByRole('button', { name: /项目文件/ }).click()
      const tree = page.getByRole('region', { name: '文件树' })
      await tree.getByText('README.md', { exact: true }).click()
      await panel.getByRole('heading', { name: '订单趋势' }).waitFor()
      expect(await tree.getByText('.env').count()).toBe(0)
      await button('保留标签').click()
      await panel.getByText('源码', { exact: true }).click()
      await expect.poll(() => panel.locator('pre code').textContent()).toContain('# 订单趋势')
      await panel.getByText('预览', { exact: true }).click()
      await button('查看查询').click()
      await tab('orders.ts').waitFor()
      await panel.locator('.hljs-keyword').first().waitFor()
      await panel.getByText(/第 2 行/).waitFor()
      await button('还原面板').click()
      await page.setViewportSize({ width: 1550, height: 898 })
      if (process.env.FABER_CAPTURE_UI) await page.screenshot({ path: 'out/panel.png' })
      await button('收起文件树').click()
      expect(await tree.count()).toBe(0)
      await button('新标签页').click()
      await panel.getByRole('button', { name: /Agent 输出/ }).click()
      await panel.getByText('Agent 输出 · 只读').waitFor()
      await tab('README.md').click()
      await page.route('https://orders.test/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<h1>Orders</h1>' }),
      )
      await button('本地预览').click()
      await page.frameLocator('iframe[title="网页预览"]').getByRole('heading', { name: 'Orders' }).waitFor()
      expect(await panel.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts')
      const address = page.getByRole('textbox', { name: '网址' })
      await address.fill('https://orders.test/next')
      await address.press('Enter')
      await expect.poll(() => panel.locator('iframe').getAttribute('src')).toBe('https://orders.test/next')
      await button('后退').click()
      await expect
        .poll(() => panel.locator('iframe').getAttribute('src'))
        .toBe('https://orders.test/overview')
      await tab('README.md').click()
      await button('关闭面板').click()
      await button('打开工作面板').click()
      expect(await tab('README.md').getAttribute('aria-selected')).toBe('true')
      await button('关闭面板').click()
      await button('新聊天').click()
      expect(await button('选择会话项目').textContent()).toContain('不在项目中')
      expect(await panel.count()).toBe(0)
      await page.getByRole('button', { name: /在 panel-fixture-.* 中新建会话/ }).click()
      await expect.poll(() => button('选择会话项目').textContent()).toContain('panel-fixture-')
      const after = await page.evaluate(() => window.agent.request({ type: 'workspace' }))
      if (after.kind !== 'workspace') throw Error('工作区读取失败')
      expect(after.workspace.chats).toMatchObject([{ projectId: workspace.workspace.projects[0]?.id }])
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
