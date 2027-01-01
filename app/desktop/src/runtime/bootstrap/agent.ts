import { driveWork } from './coding'
import type { WorkStore } from '@faber/runtime'
import { driveAgent } from './agent-driver'
import { createGate, UserError, type Executor } from '@faber/runtime'
import { exportRevision } from '@builtin/tools/artifacts/export'
import type { PrivateClient } from '../gateway/private'

export function agentExecutor(client: PrivateClient, work?: WorkStore): NonNullable<Executor['agent']> {
  return async (input, ctx) => {
    const { run, revision, signal } = ctx
    const gate = createGate(ctx, (c, wait) => client.call(run.runId, 'approve', c, wait))
    if (run.agent?.spec.mode === 'coding') {
      if (!work) throw new UserError('项目目录不可用。')
      return driveWork(work, client, gate, ctx, input, run.agent.spec)
    }
    if (revision) {
      const enabled = () => process.env.FABER_EXPORT !== '0'
      if (!enabled()) throw new UserError('导出已停用。')
      const name =
        revision.kind === 'skill' ? 'SKILL.md' : revision.kind === 'plugin' ? 'plugin.json' : 'report.md'
      const path = await client.call(run.runId, 'saveTarget', name, signal)
      return exportRevision(gate, run.runId, revision, path, signal, enabled)
    }
    return driveAgent(client, gate, ctx, input)
  }
}
