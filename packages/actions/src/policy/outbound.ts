import { ActionError } from '../execution/invoke'

export type Decision = 'deny' | 'once' | 'remember'
export interface OutboundTarget {
  name: string
  model: string
  url: string
  approved: boolean
  historyTurns: number
  codingHistory?: boolean
  estimatedTokens?: number
}

// Approval applies to exactly the material class chosen by the trusted caller.
export async function authorizeChat(
  prompt: { input: string; history: { user: string; assistant: string }[] },
  signal: AbortSignal,
  target: OutboundTarget,
  decide: (target: OutboundTarget) => Promise<Decision>,
  remember: () => Promise<void>,
) {
  signal.throwIfAborted()
  const ordinary = (input: string) => input.trim() && !input.trimStart().startsWith('/') && input.length <= 4000
  if (!ordinary(prompt.input) || prompt.history.length !== target.historyTurns ||
    prompt.history.some(turn => !ordinary(turn.user) || !turn.assistant.trim())) {
    throw new ActionError('仅允许发送普通聊天文本和已授权的历史对话。')
  }
  const choice = target.approved ? 'once' : await decide(target)
  signal.throwIfAborted()
  if (choice !== 'once' && choice !== 'remember') throw new ActionError('已拒绝发送，未向模型传输消息。')
  if (choice === 'remember') await remember()
  signal.throwIfAborted()
}
