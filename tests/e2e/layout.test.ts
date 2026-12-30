import { expect, test } from 'vitest'
import { withDesktop } from './desktop'

test('设置替换工作区导航，返回时保留输入、原页面和侧栏状态', async () => {
  await withDesktop(async (page) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const tab = (name: string) => page.getByRole('tab', { name, exact: true })
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    const sidebar = page.getByRole('complementary')
    const width = await sidebar.evaluate((node) => node.clientWidth)
    await editor.fill('待发送的内容')
    await button('设置').click()
    expect(await button('新聊天').count()).toBe(0)
    expect(await page.getByTitle('打开模型设置').isVisible()).toBe(false)
    expect(await sidebar.evaluate((node) => node.clientWidth)).toBe(width)
    const tabs = sidebar.getByRole('tablist', { name: '设置' })
    expect(await tabs.getAttribute('aria-orientation')).toBe('vertical')
    expect(await tabs.getByRole('tab').allTextContents()).toEqual(['通用', '外观', '模型'])
    expect(await tab('通用').getAttribute('aria-selected')).toBe('true')
    await tab('通用').press('ArrowDown')
    const panel = page.getByRole('tabpanel', { name: '外观' })
    await panel.waitFor()
    await button('恢复默认外观').scrollIntoViewIfNeeded()
    expect(await panel.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
    await tab('模型').click()
    const models = page.getByRole('tabpanel', { name: '模型' })
    expect(await models.evaluate((node) => node.scrollTop)).toBe(0)
    await button('返回').click()
    expect(await editor.inputValue()).toBe('待发送的内容')
    await button('定时任务').click()
    await button('收起侧栏').click()
    await page.getByTitle('打开模型设置').click()
    expect(await tab('模型').getAttribute('aria-selected')).toBe('true')
    await button('返回').click()
    await page.getByRole('heading', { name: '定时任务', exact: true }).waitFor()
    expect(await sidebar.count()).toBe(0)
    await button('展开侧栏').click()
    expect(await button('定时任务').getAttribute('aria-current')).toBe('page')
  })
})

function luminance(rgb: string) {
  const values = rgb.match(/\d+/g)?.map(Number)
  if (!values || values.length < 3 || values[3] === 0) throw new Error('无效的文字或背景颜色')
  const [r = 0, g = 0, b = 0] = values.map((value) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return r * 0.2126 + g * 0.7152 + b * 0.0722
}

test('渲染后的侧栏和输入提示文字达到 4.5 倍对比度，窄窗口仍能操作长标题项目', async () => {
  await withDesktop(async (page) => {
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme })
      await page.waitForFunction(
        (scheme) => document.documentElement.style.colorScheme === scheme,
        colorScheme,
      )
      const colors = await page.evaluate(async () => {
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((animation) => animation instanceof CSSTransition)
            .map((animation) => animation.finished),
        )
        const pair = (selector: string, pseudo?: string) => {
          const node = document.querySelector(selector)
          if (!node) throw new Error('未找到文字元素')
          let background: Element | null = node
          while (background && getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') {
            background = background.parentElement
          }
          if (!background) throw new Error('未找到文字背景')
          return {
            text: getComputedStyle(node, pseudo).color,
            background: getComputedStyle(background).backgroundColor,
          }
        }
        return [pair('aside small'), pair('aside h2'), pair('textarea', '::placeholder')]
      })
      for (const { text, background } of colors) {
        const bg = luminance(background) + 0.05
        const fg = luminance(text) + 0.05
        expect(Math.max(bg, fg) / Math.min(bg, fg)).toBeGreaterThanOrEqual(4.5)
      }
    }
    await page.setViewportSize({ width: 787, height: 526 })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    await editor.fill('第一行\n第二行\n第三行\n第四行\n第五行')
    await page.getByRole('button', { name: '本地命令' }).click()
    const list = page.getByRole('group', { name: '命令补全' })
    const rect = await list.boundingBox()
    const box = await editor.boundingBox()
    if (!rect || !box) throw new Error('输入框或列表不可见')
    expect(rect.y).toBeGreaterThanOrEqual(0)
    expect(rect.y + rect.height).toBeLessThan(box.y)
    await editor.press('Escape')
    await button('新建项目').click()
    await page.keyboard.press('Control+k')
    expect(await page.getByRole('dialog').count()).toBe(1)
    const name = '项目规划和测试超长标题'.repeat(7)
    await page.getByRole('textbox', { name: '新建项目' }).fill(name)
    await page.getByRole('dialog').getByRole('button', { name: '保存' }).click()
    const title = page.getByRole('heading', { name })
    await title.waitFor()
    expect(await button(name).getAttribute('aria-current')).toBe('page')
    expect(await title.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true)
    await button('收起侧栏').click()
    expect(await page.getByRole('complementary').count()).toBe(0)
    await button('展开侧栏').click()
    await page.getByRole('button', { name: '在项目中新建聊天' }).click()
    await editor.waitFor()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})

test('上翻阅读历史时不自动滚到底部，用户可以回到最新消息', async () => {
  await withDesktop(async (page) => {
    await page.setViewportSize({ width: 787, height: 526 })
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    await editor.fill('/skill create 滚动测试')
    await editor.press('Enter')
    await page.getByRole('button', { name: '查看与修订草稿' }).waitFor()
    const log = page.getByRole('log', { name: '消息记录' })
    await log.evaluate((node) => {
      node.scrollTop = 0
    })
    const jump = page.getByRole('button', { name: '回到底部' })
    await jump.waitFor()
    await editor.fill('/version')
    await editor.press('Enter')
    await log.getByText(/Faber v/).waitFor()
    expect(await log.evaluate((node) => node.scrollTop)).toBe(0)
    await jump.click()
    await jump.waitFor({ state: 'hidden' })
    expect(await log.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(
      2,
    )
  })
})
