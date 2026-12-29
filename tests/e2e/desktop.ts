import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { type ElectronApplication, _electron as electron, type Page } from 'playwright-core'

type Scenario = (page: Page, app: ElectronApplication) => Promise<void>

// Run successive launches with a shared, disposable profile for restart tests.
export async function withDesktop(test: Scenario, restart?: Scenario, persistent = !!restart) {
  const profile = await mkdtemp(resolve('out', 'test-profile-'))
  try {
    for (const scenario of [test, restart]) {
      if (!scenario) continue
      const app = await electron.launch({
        args: ['.', `--user-data-dir=${profile}`],
        env: { ...process.env, FABER_PERSIST_HISTORY: persistent ? '1' : '0' },
        timeout: 10000,
      })
      try {
        const page = await app.firstWindow({ timeout: 8000 })
        page.setDefaultTimeout(6000)
        page.on('pageerror', (error) => console.error(error.message))
        await page.getByRole('button', { name: '新聊天', exact: true }).waitFor()
        await page.getByTitle('打开模型设置').filter({ hasNotText: '正在连接' }).waitFor()
        await scenario(page, app)
      } finally {
        await app.close()
      }
    }
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
}
