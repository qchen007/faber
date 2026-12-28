import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('创建技能快捷入口通过受限桥接生成预览', async () => {
  await withDesktop(async page => {
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
    await page.getByRole('button', { name: '创建技能' }).click()
    const editor = page.getByRole('textbox')
    expect(await editor.inputValue()).toBe('/skill create ')
    await editor.pressSequentially('review')
    await editor.press('Enter')
    await page.getByText(/技能草稿 · SKILL.md/).waitFor()
    expect(await page.locator('article').innerText()).toContain('name: "review"')
    await page.getByRole('button', { name: '新建对话' }).click()
    await page.getByRole('heading', { name: '今天想创建什么？' }).waitFor()
  })
})
