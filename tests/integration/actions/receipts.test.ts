import { expect, test } from 'vitest'
import { SqliteRunStore } from '@faber/adapters/storage'
import { RuntimeHost, type ActionRecord, type Run } from '@faber/runtime'

test('T08 进程中断后不重做写入，核对仅更新回执', () => {
  const db = new SqliteRunStore(':memory:')
  try {
    const taskId = crypto.randomUUID(),
      runId = crypto.randomUUID()
    const run: Run = {
      taskId,
      runId,
      sequence: 1,
      status: 'running',
      text: '',
      updatedAt: 1,
      agent: {
        spec: {
          tools: false,
          selectionIds: [],
          deliverable: 'answer',
          export: { revisionId: crypto.randomUUID(), artifactId: crypto.randomUUID() },
        },
        phase: 'tools',
        detail: '',
        controlVersion: 0,
        turn: 1,
        tokens: 0,
        tools: 1,
        deadlineAt: Date.now() + 60000,
      },
    }
    db.insert(
      { task: { taskId, createdAt: 1, input: '导出', sessionId: crypto.randomUUID() }, run },
      crypto.randomUUID(),
      'start',
    )
    const a: ActionRecord = {
      callId: crypto.randomUUID(),
      operation: 'write',
      state: 'proposed',
      key: 'a',
      digest: 'x',
      target: 'test',
    }
    for (const state of ['proposed', 'authorized', 'dispatchCommitted'] as const) {
      run.sequence++
      db.update(run, undefined, {
        action: { ...a, state, dispatchId: state === 'dispatchCommitted' ? crypto.randomUUID() : undefined },
      })
    }
    const host = new RuntimeHost(db, {
      suggestions: [],
      execute: () => {
        throw Error('unexpected')
      },
      reconcile: (call) => ({ ...call, state: 'succeeded', evidence: 'verified' }),
    })
    expect(db.action(runId, a.callId)?.state).toBe('unknown')
    expect(db.find(runId)?.run.agent?.outcome).toBe('unknown')
    host.request({ type: 'reconcileCall', runId, callId: a.callId, requestId: crypto.randomUUID() })
    expect(db.action(runId, a.callId)?.state).toBe('succeeded')
    expect(db.find(runId)?.run.status).toBe('interrupted')
  } finally {
    db.close()
  }
})
