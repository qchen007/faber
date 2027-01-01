import { ActionError } from '../execution/invoke'

// Local commands and empty turns must never be sent to the model provider.
export function validateChat(prompt: { input: string; history: { user: string; assistant: string }[] }) {
  const ordinary = (input: string) => input.trim() && !input.trimStart().startsWith('/') && input.length <= 4000
  if (!ordinary(prompt.input) ||
    prompt.history.some(turn => !ordinary(turn.user) || !turn.assistant.trim())) {
    throw new ActionError('只能发送会话消息和有效的历史对话。')
  }
}
