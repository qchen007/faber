import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { firstRevision, revise } from '@faber/artifacts'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createGate, RuntimeHost, isActive } from '@faber/runtime'
import { createClient } from '@faber/sdk'
import { exportRevision } from '@builtin/tools/artifacts/export'

test('T07 导出选中修订，重复请求只执行一次，不覆盖已有目标', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'faber-export-'))
  const file = join(dir, 'document.md')
  const store = new SqliteRunStore(':memory:')
  try {
    const taskId = crypto.randomUUID(),
      runId = crypto.randomUUID()
    const rev = firstRevision(runId, { kind: 'skill', content: 'first' })
    store.insert(
      {
        task: { taskId, sessionId: crypto.randomUUID(), createdAt: 1, input: '/skill create A' },
        run: { taskId, runId, sequence: 1, status: 'running', text: 'first', updatedAt: 1 },
      },
      crypto.randomUUID(),
      'start',
    )
    store.update({ ...store.find(runId)!.run, sequence: 2, status: 'completed' }, rev)
    store.workspace({
      type: 'configureChat',
      id: store.find(runId)!.task.sessionId,
      preferences: { model: 'default', contextEnabled: true, permission: 'full' },
    })
    store.appendRevision(revise(rev, 'second'))
    const host = new RuntimeHost(store, {
      suggestions: [],
      execute: () => '',
      agent: async (_, ctx) => {
        const gate = createGate(ctx, async (c) => ({ ...c, choice: 'once' }))
        return exportRevision(gate, ctx.run.runId, ctx.revision!, file, ctx.signal)
      },
    })
    const client = createClient({ request: async (c) => host.request(c) })
    const id = crypto.randomUUID()
    const start = () => client.exportRevision(rev.artifactId, rev.revisionId, id)
    const first = await start()
    expect((await start()).run.runId).toBe(first.run.runId)
    await vi.waitFor(() => expect(isActive(store.latest(first.task.taskId)!.run.status)).toBe(false))
    expect(store.latest(first.task.taskId)?.run, store.latest(first.task.taskId)?.run.text).toMatchObject({
      status: 'completed',
    })
    const second = await client.exportRevision(rev.artifactId, rev.revisionId)
    await vi.waitFor(() => expect(isActive(store.latest(second.task.taskId)!.run.status)).toBe(false))
    expect(store.latest(second.task.taskId)?.run.status).toBe('failed')
    expect(readFileSync(file, 'utf8')).toBe('first')
    expect(store.events(first.run.runId, 0).some((x) => x.progress?.approvalId)).toBe(false)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
