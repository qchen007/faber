import type { Policy, Access } from '../policy'

export class ActionError extends Error {}

export interface Operation<T> extends Access {
  readonly id: string
  readonly version: string
  execute(argument: string, signal: AbortSignal): T
}

// Visibility is advisory. Resolve the trusted binding again immediately before dispatch.
export function invoke<T>(
  selected: Operation<T>,
  lookup: (id: string) => Operation<T> | undefined,
  permits: Policy,
  argument: string,
  signal: AbortSignal,
): T {
  signal.throwIfAborted()
  const current = lookup(selected.id)
  if (current !== selected || !permits(current)) throw new ActionError('该能力未注册或未授权。')
  return current.execute(argument, signal)
}
