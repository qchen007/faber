import { onTestFinished } from 'vitest'
import { desktopCommands } from '@desktop/runtime/bootstrap/commands'
import { RuntimeHost, type Executor } from '@faber/runtime'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createClient } from '@faber/sdk'

export function fixture(executor: Executor = desktopCommands(), timeout?: number) {
  const store = new SqliteRunStore()
  onTestFinished(() => store.close())
  const host = new RuntimeHost(store, executor, timeout)
  const client = createClient({ request: async command => host.request(command) })
  return { store, host, client }
}
