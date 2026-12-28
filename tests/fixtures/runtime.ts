import { onTestFinished } from 'vitest'
import { desktopCommands } from '@desktop/runtime/bootstrap/commands'
import { RuntimeHost } from '@faber/runtime'
import { SqliteRunStore } from '@faber/storage'
import { createClient } from '@faber/sdk'
import type { Ports } from '@faber/kernel'

export function fixture(ports: Ports = { commands: desktopCommands() }, timeout?: number) {
  const store = new SqliteRunStore()
  onTestFinished(() => store.close())
  const host = new RuntimeHost(store, ports, timeout)
  const client = createClient({ request: async command => host.request(command) })
  return { store, host, client }
}
