import { test, expect, vi } from 'vitest'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createGate, RuntimeHost, type ModelRoute } from '@faber/runtime'

test.each(['before', 'after'])('T02–T03 %s commit，重试存储不重放执行', async (when) => {
  const db = new SqliteRunStore()
  const execute = vi.fn(() => 'done')
  const host = new RuntimeHost(db, { suggestions: [], execute })
  for (const key of ['insert', 'update'] as const) {
    const original = db[key].bind(db) as (...args: unknown[]) => void
    vi.spyOn(db, key).mockImplementationOnce((...args: unknown[]) => {
      if (when === 'after') original(...args)
      throw new Error('storage')
    })
  }
  const start = {
    type: 'start' as const,
    input: 'test',
    sessionId: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
  }
  const reply = host.request(start)
  expect(host.request(start)).toEqual(reply)
  expect(host.request({ ...start, input: 'other' })).toMatchObject({ code: 'CONFLICT' })
  await vi.waitFor(() => expect(db.history()[0]?.run.status).toBe('completed'))
  expect(execute).toHaveBeenCalledTimes(1)
  expect(db.events(db.history()[0]!.run.runId, 0).map((e) => e.sequence)).toEqual([1, 2, 3])
  db.close()
})
test.each(['proposed', 'awaitingApproval', 'authorized', 'dispatchCommitted', 'succeeded', 'completed'])(
  'T03 %s 提交已完成但确认丢失，不能重发',
  async (point) => {
    const db = new SqliteRunStore()
    try {
      const route: ModelRoute = {
        ref: { id: crypto.randomUUID(), connectionId: crypto.randomUUID(), revision: 1, name: 'mock' },
        contextWindow: 8192,
        outputTokens: 128,
      }
      const perform = vi.fn(async () => 'ok')
      const host = new RuntimeHost(db, {
        suggestions: [],
        execute: () => '',
        currentModel: () => route,
        planContext: () => ({
          history: [],
          snapshot: { sourceRunIds: [], estimatedTokens: 30, contextWindow: 8192, truncated: false },
        }),
        agent: async (_, ctx) => {
          const gate = createGate(ctx, async (c) => ({ ...c, choice: 'once' }))
          return gate.invoke({
            key: 'write',
            title: 'save',
            detail: 'test',
            payload: 'draft',
            perform,
            scope: {
              subject: ctx.run.runId,
              capability: 'apply-reviewed',
              version: '1',
              effect: 'write',
              target: 'A',
              purpose: 'test',
              material: 'v1',
            },
            authority: () => ({
              enabled: true,
              isolated: true,
              version: '1',
              ceiling: ['write'],
              resources: ['A'],
            }),
          })
        },
      })
      const update = db.update.bind(db)
      let lost = false
      vi.spyOn(db, 'update').mockImplementation((run, rev, record) => {
        update(run, rev, record)
        if (!lost && (record?.action?.state === point || run.status === point)) {
          lost = true
          throw new Error('lost acknowledgement')
        }
      })
      const request = {
        type: 'start' as const,
        input: 'X',
        requestId: crypto.randomUUID(),
        sessionId: crypto.randomUUID(),
        options: {
          mode: 'agent' as const, selectionIds: [], deliverable: 'answer' as const,
          initialPreferences: { model: 'default', contextEnabled: true, permission: 'project' as const },
        },
      }
      host.request(request)
      await vi.waitFor(() =>
        expect(db.history()[0]?.run.status).toBe(point === 'dispatchCommitted' ? 'interrupted' : 'completed'),
      )
      expect(lost).toBe(true)
      expect(perform).toHaveBeenCalledTimes(point === 'dispatchCommitted' ? 0 : 1)
      const run = db.history()[0]!.run
      expect(db.events(run.runId, 0).map((e) => e.sequence)).toEqual(
        Array.from({ length: run.sequence }, (_, i) => i + 1),
      )
      expect(
        host.request({ ...request, options: { ...request.options, selectionIds: [crypto.randomUUID()] } }),
      ).toMatchObject({ code: 'CONFLICT' })
    } finally {
      db.close()
    }
  },
)
