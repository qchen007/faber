import { UserError, type Task } from '@faber/domain'
import type { Ports } from '../../ports'

// One decision per turn. The host owns scheduling and all state transitions.
export async function runTurn(task: Task, ports: Ports, signal: AbortSignal) {
  signal.throwIfAborted()
  let output = ''
  if (task.input.startsWith('/')) {
    output = await ports.commands.execute(task.input, signal)
  } else {
    if (!ports.model) throw new UserError('尚未接入模型。当前支持本地命令，输入 /help 查看列表。')
    for await (const chunk of ports.model.generate(task.input, signal)) {
      signal.throwIfAborted()
      output += chunk
    }
  }
  signal.throwIfAborted()
  if (!output.trim()) throw new UserError('执行结束但未返回内容。')
  return output
}
