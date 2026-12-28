import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('从斜杠提示选择创建插件，只显示未安装的草稿', async () => {
  await withDesktop(async page => {
    const editor = page.getByRole('textbox')
    await editor.fill('/pl')
    await page.getByRole('button', { name: /\/plugin create/ }).click()
    expect(await editor.inputValue()).toBe('/plugin create ')
    await editor.fill('/plugin create 周报助手')
    await editor.press('Enter')
    await page.getByText(/插件草稿 · plugin.json/).waitFor()
    expect(await page.locator('article').innerText()).toContain('"permissions": []')
  })
})
