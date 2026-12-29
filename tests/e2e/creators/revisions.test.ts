import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('插件与技能入口生成的草稿可以修订和比较，重启后成果与原始运行各自保留', async () => {
  await withDesktop(
    async (page) => {
      await page.getByRole('button', { name: '插件与技能', exact: true }).click()
      await page.getByRole('button', { name: '开始创建' }).first().click()
      const input = page.getByRole('textbox', { name: '聊天输入框' })
      expect(await input.inputValue()).toBe('/skill create ')
      await input.fill('/skill create 修订验证')
      await input.press('Enter')
      await page.getByRole('button', { name: '查看与修订草稿' }).click()
      const editor = page.getByRole('textbox', { name: '草稿内容' })
      await editor.waitFor()
      await editor.fill(`${await editor.inputValue()}\n补充内容`)
      await page.getByRole('region', { name: '新增' }).filter({ hasText: '补充内容' }).waitFor()
      await page.getByRole('button', { name: '保存新版本' }).click()
      await page
        .getByText(/版本 2 ·/)
        .first()
        .waitFor()
      await page.getByRole('dialog').getByRole('button', { name: '关闭草稿' }).click()
      expect(await page.locator('article').innerText()).not.toContain('补充内容')
    },
    async (page) => {
      await page.getByRole('button', { name: '插件与技能', exact: true }).click()
      await page.getByRole('button', { name: '打开草稿' }).click()
      const editor = page.getByRole('textbox', { name: '草稿内容' })
      expect(await editor.inputValue()).toContain('补充内容')
      await page.getByRole('combobox', { name: '草稿版本' }).click()
      await page.getByRole('option', { name: /版本 1 ·/ }).click()
      expect(await editor.inputValue()).not.toContain('补充内容')
      await page.getByRole('button', { name: '恢复为新版本' }).click()
      await page
        .getByText(/版本 3 ·/)
        .first()
        .waitFor()
      const result = await page.evaluate(() => window.agent.request({ type: 'history' }))
      expect(result.kind === 'history' && result.entries).toHaveLength(1)
    },
  )
})
