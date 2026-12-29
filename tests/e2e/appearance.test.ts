import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { expect, test } from 'vitest'
import { withDesktop } from './desktop'

function controls(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const combo = (name: string) => page.getByRole('combobox', { name, exact: true })
  const tab = (name: string) => page.getByRole('tab', { name })
  async function choose(name: string, option: string) {
    await combo(name).click()
    const list = await combo(name).getAttribute('aria-controls')
    const options = page.locator(`[id="${list}"]`)
    await options.getByRole('option', { name: option, exact: true }).click()
    await options.waitFor({ state: 'hidden' })
  }
  return { button, combo, tab, choose }
}

test('跟随系统切换颜色，自定义强调色可还原，纯色背景即时显示', async () => {
  await withDesktop(async (page) => {
    const { button, tab } = controls(page)
    await button('设置').click()
    await tab('外观').click()
    const mode = () => page.evaluate(() => document.documentElement.style.colorScheme)
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(mode).toBe('dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(mode).toBe('light')
    await button('深色').click()
    await expect.poll(mode).toBe('dark')
    const accent = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent'))
    const original = await accent()
    await button('自定义强调色').click()
    await page.getByRole('textbox').fill('FFCC88')
    await expect.poll(accent).toBe('#ffcc88')
    await page.getByRole('heading', { name: '主题', exact: true }).click()
    await page.getByRole('textbox').waitFor({ state: 'hidden' })
    await button('跟随主题').click()
    await expect.poll(accent).toBe(original)
    await page.getByText('纯色', { exact: true }).click()
    await button('选择背景颜色').click()
    await page.getByRole('textbox').fill('203549')
    await expect
      .poll(() => page.locator('main').evaluate((node) => getComputedStyle(node).backgroundColor))
      .toBe('rgb(32, 53, 73)')
    await page.getByRole('heading', { name: '背景', exact: true }).click()
    await button('新聊天').click()
    await page.getByRole('textbox', { name: '聊天输入框' }).waitFor()
    expect(await page.locator('main').evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(
      'rgb(32, 53, 73)',
    )
  })
})

test('临时历史下记住通用偏好、外观和窗口缩放，重置仅影响外观', async () => {
  await withDesktop(
    async (page, app) => {
      const { button, tab, choose, combo } = controls(page)
      await button('设置').click()
      await page.getByRole('switch', { name: '按 Enter 发送' }).click()
      await tab('外观').click()
      await button('深色').click()
      await button('海洋蓝').click()
      await button('橙色').click()
      await page.getByText('纯色', { exact: true }).click()
      await button('选择背景颜色').waitFor()
      await choose('界面字号', '15 px')
      await choose('内容字号', '20 px')
      await choose('代码字号', '17 px')
      await combo('内容字体').fill('Georgia')
      await combo('内容字体').press('Tab')
      const preview = page.getByRole('region', { name: '字体预览' })
      await expect
        .poll(() => preview.locator('p').evaluate((node) => getComputedStyle(node).fontFamily))
        .toContain('Georgia')
      expect(await preview.locator('pre').evaluate((node) => getComputedStyle(node).fontSize)).toBe('17px')
      expect(await preview.locator('p').evaluate((node) => getComputedStyle(node).fontSize)).toBe('20px')
      await choose('界面缩放', '125%')
      await expect
        .poll(() =>
          app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor()),
        )
        .toBeCloseTo(1.25)
    },
    async (page, app) => {
      const { button, tab } = controls(page)
      const editor = page.getByRole('textbox', { name: '聊天输入框' })
      expect(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark')
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor(),
        ),
      ).toBeCloseTo(1.25)
      expect(
        await editor.evaluate((node) => [getComputedStyle(node).fontSize, getComputedStyle(node).fontFamily]),
      ).toEqual(['20px', expect.stringContaining('Georgia')])
      await editor.fill('/help')
      await editor.press('Enter')
      expect(await editor.inputValue()).toContain('/help')
      await button('设置').click()
      await tab('外观').click()
      for (const name of ['深色', '海洋蓝', '橙色'])
        expect(await button(name).getAttribute('aria-pressed')).toBe('true')
      await button('选择背景颜色').waitFor()
      await button('恢复默认外观').click()
      await page.getByRole('dialog').getByRole('button', { name: '恢复默认' }).click()
      await expect.poll(() => button('跟随系统').getAttribute('aria-pressed')).toBe('true')
      expect(await button('默认紫').getAttribute('aria-pressed')).toBe('true')
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor(),
        ),
      ).toBeCloseTo(1)
      await tab('通用').click()
      expect(await page.getByRole('switch', { name: '按 Enter 发送' }).getAttribute('aria-checked')).toBe(
        'false',
      )
    },
    false,
  )
})

test('背景图片通过受限协议加载，调节效果后刷新保留，移除仅删除副本', async () => {
  await withDesktop(async (page, app) => {
    const { button, tab } = controls(page)
    const directory = await app.evaluate(({ app }) => app.getPath('userData'))
    const source = join(directory, 'sample.png')
    await page.screenshot({ path: source })
    const replacement = join(directory, 'replacement.jpg')
    await page.screenshot({ path: replacement, type: 'jpeg' })
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths.splice(0, 1) })
      },
      [source, replacement],
    )
    await button('设置').click()
    await tab('外观').click()
    await page.getByText('图片', { exact: true }).click()
    await page.getByRole('button', { name: /选择图片/ }).click()
    const blur = page.getByRole('slider', { name: '模糊度' })
    await blur.press('ArrowRight')
    await page.getByRole('slider', { name: '遮罩强度' }).press('ArrowLeft')
    await page.reload()
    await button('设置').click()
    await tab('外观').click()
    expect(await blur.getAttribute('aria-valuenow')).toBe('9')
    expect(await page.getByRole('slider', { name: '遮罩强度' }).getAttribute('aria-valuenow')).toBe('64')
    const id = await page.evaluate(async () => {
      const response = await window.agent.settings?.({ type: 'get' })
      if (response?.kind !== 'settings') throw new Error('缺少设置')
      const id = response.value.appearance.background.imageId
      const image = new Image()
      image.src = `faber-background://local/${id}`
      await image.decode()
      return id
    })
    const managed = join(directory, 'backgrounds', `${id}.png`)
    expect(existsSync(managed)).toBe(true)
    await page.getByRole('button', { name: /更换图片/ }).click()
    await expect.poll(() => existsSync(managed)).toBe(false)
    const next = await page.evaluate(async () => {
      const result = await window.agent.settings?.({ type: 'get' })
      if (result?.kind !== 'settings') throw new Error('缺少设置')
      return result.value.appearance.background.imageId
    })
    const updated = join(directory, 'backgrounds', `${next}.png`)
    expect(existsSync(updated)).toBe(true)
    await button('移除背景图片').click()
    await blur.waitFor({ state: 'hidden' })
    expect(existsSync(source)).toBe(true)
    expect(existsSync(replacement)).toBe(true)
    expect(existsSync(updated)).toBe(false)
  })
})

test('窄窗口与高缩放仍可编辑外观，快捷键可恢复缩放', async () => {
  await withDesktop(async (page, app) => {
    const { button, tab, choose } = controls(page)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(800, 560))
    await button('设置').click()
    await tab('外观').click()
    await button('浅色').click()
    await choose('界面字号', '20 px')
    await choose('界面缩放', '150%')
    await page.waitForFunction(() => innerWidth < 600)
    await button('森林绿').click()
    await button('恢复默认外观').scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    expect(
      await page.locator('main > section').evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
    ).toBe(true)
    await page.keyboard.press('Control+0')
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor()),
      )
      .toBeCloseTo(1)
  })
})
