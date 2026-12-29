import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('紧凑窗口下部分和完整命令均只执行一次，选择后收起补全', async () => {
  await withDesktop(async (page) => {
    await page.setViewportSize({ width: 787, height: 526 })
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    const help = page.getByRole('main').getByRole('button', { name: /\/help/ })
    for (const prefix of ['/', '/help']) {
      await editor.fill(prefix)
      await help.click()
      await page
        .getByRole('article')
        .getByText(/查看可用命令/)
        .waitFor()
      await expect.poll(() => editor.inputValue()).toBe('')
      expect(await help.count()).toBe(0)
      await page.getByRole('button', { name: '新聊天', exact: true }).click()
    }
    const history = await page.evaluate(() => window.agent.request({ type: 'history' }))
    expect(history.kind === 'history' && history.entries).toHaveLength(2)
  })
})

test('命令选择器和独立快捷操作保留未发送输入，切换会话后仍可继续编辑', async () => {
  await withDesktop(async (page) => {
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    await editor.fill('我的工作')
    await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
    const before = await page.evaluate(() => window.agent.request({ type: 'history' }))
    expect(before.kind === 'history' && before.entries).toHaveLength(0)
    await editor.press('Shift+Enter')
    await editor.pressSequentially('note')
    const draft = '我的工作\nnote'
    expect(await editor.inputValue()).toBe(draft)
    expect(await page.getByRole('button', { name: '创建技能' }).count()).toBe(0)
    await page.getByRole('button', { name: '本地命令' }).click()
    await page.getByRole('button', { name: /\/plugin create/ }).waitFor()
    expect(await editor.inputValue()).toBe(draft)
    await editor.press('Escape')
    await page.getByRole('button', { name: '查看命令' }).click()
    await page
      .getByRole('article')
      .getByText(/查看可用命令/)
      .waitFor()
    expect(await editor.inputValue()).toBe(draft)
    await page.getByRole('button', { name: '新聊天', exact: true }).click()
    await expect.poll(() => editor.inputValue()).toBe('')
    await page.getByRole('complementary').getByRole('button', { name: '/help', exact: true }).click()
    await expect.poll(() => editor.inputValue()).toBe(draft)
  })
})

test('编辑草稿时全局搜索让位给弹窗，收起侧栏后搜索仍可用', async () => {
  await withDesktop(async (page) => {
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    await editor.fill('/plugin create 编辑中')
    await editor.press('Enter')
    await page.getByRole('button', { name: '查看与修订草稿' }).click()
    const body = page.getByRole('textbox', { name: '草稿内容' })
    await body.fill('未保存的修改')
    await body.press('Control+k')
    expect(await page.getByRole('dialog').count()).toBe(1)
    expect(await body.inputValue()).toBe('未保存的修改')
    await page.getByRole('button', { name: '放弃修改' }).click()
    await page.getByRole('button', { name: '收起侧栏' }).click()
    await page.keyboard.press('Control+k')
    await page.getByRole('textbox', { name: '搜索聊天内容' }).waitFor()
  })
})
