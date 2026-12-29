import { ActionError } from '../execution/invoke'

export type Decision = 'deny' | 'once' | 'remember'
export interface OutboundTarget {
  name: string
  model: string
  url: string
  approved: boolean
}

// Only the current plain-text submission is eligible. The caller re-resolves
// the pinned connection revision after any asynchronous approval or vault read.
export async function authorizeChat(
  input: string,
  signal: AbortSignal,
  target: OutboundTarget,
  decide: (target: OutboundTarget) => Promise<Decision>,
  remember: () => Promise<void>,
) {
  signal.throwIfAborted()
  if (!input.trim() || input.trimStart().startsWith('/') || input.length > 4000) {
    throw new ActionError('仅允许发送当前输入的聊天文本。')
  }
  const choice = target.approved ? 'once' : await decide(target)
  signal.throwIfAborted()
  if (choice !== 'once' && choice !== 'remember') throw new ActionError('已拒绝发送，未向模型传输消息。')
  if (choice === 'remember') await remember()
  signal.throwIfAborted()
}
