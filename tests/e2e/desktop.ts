import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { _electron as electron, type Page } from 'playwright-core'

type Scenario = (page: Page) => Promise<void>

// Run successive launches with a shared, disposable profile for restart tests.
export async function withDesktop(test: Scenario, restart?: Scenario) {
  const profile = await mkdtemp(resolve('out', 'test-profile-'))
  try {
    for (const scenario of [test, restart]) {
      if (!scenario) continue
      const app = await electron.launch({
        args: ['.', '--user-data-dir=' + profile],
        env: { ...process.env, FABER_PERSIST_HISTORY: restart ? '1' : '0' },
        timeout: 10000,
      })
      try {
        const page = await app.firstWindow({ timeout: 8000 })
        page.setDefaultTimeout(6000)
        page.on('pageerror', error => console.error(error.message))
        await page.getByText('本地命令模式').waitFor()
        await scenario(page)
      } finally {
        await app.close()
      }
    }
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
}
