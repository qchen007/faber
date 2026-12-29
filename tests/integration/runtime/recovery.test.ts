import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { transition, type Run } from '@faber/runtime/domain'
import { SqliteRunStore } from '@faber/adapters/storage'
import { RuntimeHost } from '@faber/runtime'

test('重新打开数据库时标记未完成运行，读取历史不会重做操作', () => {
  const dir = mkdtempSync(join(tmpdir(), 'faber-recovery-'))
  const file = join(dir, 'runs.sqlite')
  const task = { taskId: crypto.randomUUID(), sessionId: crypto.randomUUID(), input: '/send', createdAt: Date.now() }
  const run: Run = {
    runId: crypto.randomUUID(), taskId: task.taskId, status: 'queued',
    text: '', updatedAt: Date.now(), sequence: 1,
  }
  const requestId = crypto.randomUUID()
  const execute = vi.fn(() => '执行')
  const store = new SqliteRunStore(file)
  try {
    store.insert({ task, run }, requestId, 'start')
    store.update(transition(run, 'running'))
    expect(() => store.update(transition(run, 'cancelled'))).toThrow('记录已变更')
  } finally {
    store.close()
  }

  const reopened = new SqliteRunStore(file)
  try {
    const host = new RuntimeHost(reopened, { suggestions: [], execute })
    const start = { type: 'start', sessionId: task.sessionId, input: task.input, requestId } as const
    expect(host.request(start)).toMatchObject({ entry: { run: { status: 'interrupted', sequence: 3 } } })
    expect(reopened.events(run.runId, 0).map(e => e.status)).toEqual(['queued', 'running', 'interrupted'])
    expect(execute).not.toHaveBeenCalled()
  } finally {
    reopened.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
