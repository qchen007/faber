import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('并发修订冲突保留本地内容，核对最新版本后可以追加保存', async () => {
  await withDesktop(async (page) => {
    const editor = page.getByRole('textbox', { name: '聊天输入框' })
    await editor.fill('/skill create 协作修订')
    await editor.press('Enter')
    await page.getByRole('button', { name: '查看与修订草稿' }).click()
    const body = page.getByRole('textbox', { name: '草稿内容' })
    await body.fill('本地内容')
    await page.evaluate(async () => {
      const { request } = window.agent
      const index = await request({ type: 'workspace' })
      if (index.kind !== 'workspace' || !index.workspace.drafts[0]) throw new Error('找不到草稿')
      const { artifactId } = index.workspace.drafts[0]
      const data = await request({ type: 'revisions', artifactId })
      if (data.kind !== 'revisions' || !data.revisions[0]) throw new Error('找不到版本')
      const result = await request({
        type: 'revise',
        artifactId,
        baseRevisionId: data.revisions[0].revisionId,
        content: '其他人的内容',
      })
      if (result.kind !== 'revisions') throw new Error('未能创建并发版本')
    })
    const save = page.getByRole('button', { name: '保存新版本' })
    await save.click()
    await page.getByRole('button', { name: '对比最新版本' }).click()
    expect(await body.inputValue()).toBe('本地内容')
    await page.getByRole('region', { name: '删除' }).getByText('其他人的内容').waitFor()
    await page.getByRole('region', { name: '新增' }).getByText('本地内容').waitFor()
    await save.click()
    await page
      .getByText(/版本 3 ·/)
      .first()
      .waitFor()
    expect(await body.inputValue()).toBe('本地内容')
  })
})
