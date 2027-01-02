import { ActionGate, type Challenge, type Consent } from '@faber/actions'
import type { AgentExecution } from '../../ports/executor'

export function createGate(
  ctx: AgentExecution,
  decide: (c: Challenge, signal: AbortSignal) => Promise<Consent>,
) {
  return new ActionGate({
    permission: ctx.run.agent?.permission ?? 'read',
    signal: ctx.signal,
    ready: ctx.ready,
    controlVersion: ctx.controlVersion,
    deadlineAt: ctx.run.agent!.deadlineAt,
    decide,
    log(action, detail) {
      ctx.report(
        {
          detail: detail.slice(0, 500),
          callId: action.callId,
          approvalId: action.state === 'awaitingApproval' ? action.approvalId : undefined,
          ...(action.state === 'unknown' && { outcome: 'unknown' as const }),
        },
        { action },
      )
    },
  })
}
