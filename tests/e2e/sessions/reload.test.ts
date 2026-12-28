import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('刷新桌面界面后恢复会话，不会重复运行任务', async () => {
  await withDesktop(async page => {
    const editor = page.getByRole('textbox')
    await editor.fill('/version')
    await editor.press('Enter')
    await page.locator('article').getByText(/Faber v/).waitFor()
    await page.reload()
    await page.locator('article').getByText(/Faber v/).waitFor()
    expect(await page.locator('article').count()).toBe(1)
    const result = await page.evaluate(() => window.agent.request({ type: 'history' }))
    expect(result.kind === 'history' && result.entries.length).toBe(1)
  })
})
