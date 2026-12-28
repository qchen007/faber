import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('开启持久化后，重启桌面进程能从隔离的用户目录恢复对话', async () => {
  await withDesktop(async page => {
    await page.getByText('对话保存在本机').waitFor()
    await page.getByRole('textbox').fill('/skill create 重启验证')
    await page.getByRole('textbox').press('Enter')
    await page.getByText(/技能草稿 · SKILL.md/).waitFor()
  }, async page => {
    await page.getByText(/技能草稿 · SKILL.md/).waitFor()
    expect(await page.locator('article').innerText()).toContain('重启验证')
  })
})
