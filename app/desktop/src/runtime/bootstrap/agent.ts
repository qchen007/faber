import type { WorkStore } from '@faber/runtime'
import { driveAgent } from './agent-driver'
import { createGate, UserError, type Executor } from '@faber/runtime'
import { exportRevision } from '@builtin/tools/artifacts/export'
import type { PrivateClient } from '../gateway/private'

export function agentExecutor(client: PrivateClient, work?: WorkStore): NonNullable<Executor['agent']> {
  return async (input, ctx) => {
    const { run, revision, signal } = ctx
    const gate = createGate(ctx, (c, wait) => client.call(run.runId, 'approve', c, wait))
    if (revision) {
      const ref = run.agent?.spec.binding
      const root = ref && work?.root(ref)
      if (run.agent?.permission === 'read' || (run.agent?.permission === 'project' && !root))
        throw new UserError('当前权限不能导出到文件，请绑定项目或切换权限。')
      const enabled = () => process.env.FABER_EXPORT !== '0'
      if (!enabled()) throw new UserError('导出已停用。')
      const name =
        revision.kind === 'skill' ? 'SKILL.md' : revision.kind === 'plugin' ? 'plugin.json' : 'report.md'
      const path = await client.call(run.runId, 'saveTarget', name, signal)
      return exportRevision(
        gate,
        run.runId,
        revision,
        path,
        signal,
        enabled,
        run.agent?.permission === 'project' ? root : undefined,
      )
    }
    return driveAgent(client, gate, ctx, input, work)
  }
}
