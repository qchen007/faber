import { invoke, type Policy } from '@faber/actions'
import { capabilityId, parseIntent } from '@faber/commands'
import type { CommandCatalog } from '@faber/extensions'
import { UserError } from '../../domain'
import type { Executor, ExecutionResult, Infer } from '../../ports/executor'

export function createExecutor(
  catalog: CommandCatalog<ExecutionResult | Promise<ExecutionResult>>,
  permits: Policy,
  infer?: Infer,
): Executor {
  return {
    get suggestions() {
      return catalog.enabled().filter(permits)
        .map(({ spec: { name, description } }) => ({ name, description }))
    },
    execute(input, signal, run, prompt) {
      signal.throwIfAborted()
      const intent = parseIntent(input, catalog.specs)
      if (intent.kind === 'prompt') {
        if (!infer) throw new UserError('尚未接入模型。当前支持本地命令，输入 /help 查看列表。')
        return infer(intent.input, signal, run, prompt)
      }
      if (intent.kind === 'command') {
        const selected = catalog.find(capabilityId(intent.spec.action))
        if (selected) return invoke(selected, id => catalog.find(id), permits, intent.argument, signal)
      }
      throw new UserError('没有找到这条命令。输入 /help 查看可用命令。')
    },
  }
}
