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
  function createProject(project: { id: string; name: string }) {
    const ticket = crypto.randomUUID()
    store.work.offer(project.id, ticket, {
      name: project.name, path: process.cwd(), identity: crypto.randomUUID(), branch: '非 Git 目录',
    })
    return store.work.bind(project.id, ticket)
  }
  return { store, host, client, createProject }
}
