import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { selectFolder, withDesktop } from './desktop'

test('项目内聊天支持搜索、移出、归档和恢复，草稿跟随所属会话', async () => {
  await withDesktop(async (page, app) => {
    const button = (name: string) => page.getByRole('button', { name })
    expect(await button('成果').count()).toBe(0)
    await selectFolder(app)
    await button('新建项目').click()
    await button('创建第一个项目').waitFor()
    await selectFolder(app, '产品研发')
    await button('新建项目').click()
    await page.getByRole('heading', { name: '产品研发' }).waitFor()
    const created = await page.evaluate(() => window.agent.request({ type: 'workspace' }))
    expect(created.kind === 'workspace' && created.workspace.projects).toHaveLength(1)
    await button('在项目中新建聊天').click()
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    await editor.fill('/skill create 发布记录')
    await editor.press('Enter')
    await button('查看与修订草稿').waitFor()
    await page.locator('aside').getByRole('button', { name: '产品研发', exact: true }).click()
    await button('打开草稿').click()
    expect(await page.getByRole('textbox', { name: '草稿内容' }).inputValue()).toContain('发布记录')
    await button('关闭草稿').click()
    await page.keyboard.press('Control+k')
    const search = page.getByRole('textbox', { name: '搜索聊天内容' })
    await search.fill('发布记录')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '管理聊天' }).click()
    await page.getByRole('menuitem', { name: '归档' }).click()
    await dialog.getByText('没有匹配的聊天').waitFor()
    await dialog.getByText('已归档').click()
    await dialog.getByRole('button', { name: '管理聊天' }).click()
    await page.getByRole('menuitem', { name: '取消归档' }).click()
    await dialog.getByText('没有匹配的聊天').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('main').getByRole('button', { name: '管理聊天' }).click()
    await page.getByRole('menuitem', { name: '移动到项目' }).hover()
    await page.getByRole('menuitem', { name: '移出项目' }).click()
    await page.getByText(/项目内聊天和定时任务生成/).waitFor()
    await page.locator('aside').getByText('/skill create 发布记录', { exact: true }).click()
    await button('查看与修订草稿').waitFor()
  })
})

test('定时任务可暂停、立即执行和查看记录，重启后保留计划', async () => {
  await withDesktop(
    async (page, app) => {
      const button = (name: string) => page.getByRole('button', { name })
      await selectFolder(app, '计划项目')
      await button('新建项目').click()
      await page.getByRole('heading', { name: '计划项目' }).waitFor()
      await button('定时任务').click()
      await button('新建定时任务').click()
      await page.getByPlaceholder('给任务起个名字').fill('本地检查')
      const form = page.getByRole('dialog')
      await form.getByRole('combobox', { name: '执行命令' }).click()
      await page.getByRole('option', { name: /\/skill create/ }).click()
      await form.getByLabel('草稿名称').fill('每日摘要')
      await form.getByRole('combobox', { name: '关联项目' }).click()
      await page.getByRole('option', { name: '计划项目' }).click()
      await form.getByRole('button', { name: '保存计划' }).click()
      await page.getByRole('switch', { name: '启用 本地检查' }).click()
      await page.getByText('已暂停').waitFor()
      await button('立即执行').click()
      await page.getByText(/已提交，可在运行记录/).waitFor()
      await button('运行记录').click()
      await page
        .locator('article')
        .getByText(/技能草稿/)
        .first()
        .waitFor()
    },
    async (page) => {
      await page.getByRole('button', { name: '计划项目', exact: true }).click()
      await page
        .getByRole('button', { name: /打开草稿.*每日摘要/ })
        .first()
        .waitFor()
      await page.getByRole('button', { name: '定时任务', exact: true }).click()
      await page.getByText('已暂停').waitFor()
      await page.getByRole('button', { name: '运行记录' }).click()
      await page
        .locator('article')
        .getByText(/技能草稿/)
        .first()
        .waitFor()
    },
  )
})

test('临时会话退出后仍能在项目面板直接读取绑定文件夹', async () => {
  await withDesktop(
    async (page, app) => {
      await selectFolder(app, '永久目录')
      await page.getByRole('button', { name: '新建项目', exact: true }).click()
      await page.getByRole('heading', { name: '永久目录' }).waitFor()
      const root = await app.evaluate(({ app }) => app.getPath('userData'))
      await writeFile(join(root, '永久目录', 'README.md'), '# 已恢复的项目')
      await page.getByRole('button', { name: '在项目中新建聊天' }).click()
      await page.getByRole('textbox', { name: '聊天输入框' }).fill('/version')
      await page.getByRole('button', { name: '发送', exact: true }).click()
      await page
        .getByRole('article')
        .getByText(/Faber v/)
        .waitFor()
    },
    async (page) => {
      const result = await page.evaluate(() => window.agent.request({ type: 'workspace' }))
      if (result.kind !== 'workspace') throw Error('工作区读取失败')
      expect(result.workspace.chats).toHaveLength(0)
      await page.getByRole('button', { name: '在 永久目录 中新建会话' }).click()
      await page.getByRole('button', { name: '项目目录选项' }).waitFor()
      await page.getByRole('button', { name: '打开工作面板' }).click()
      const panel = page.getByRole('region', { name: '工作面板' })
      await panel.getByRole('button', { name: /项目文件/ }).click()
      await page.getByRole('region', { name: '文件树' }).getByText('README.md', { exact: true }).click()
      await panel.getByRole('heading', { name: '已恢复的项目' }).waitFor()
    },
    false,
  )
})
