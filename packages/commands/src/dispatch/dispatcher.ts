import type { CapabilityRegistry } from '@faber/capabilities'
import { UserError } from '@faber/domain'
import { resolveCommand } from '../parser/resolve'
import type { CommandSpec } from '../spec/command-spec'

export function capabilityId({ action }: CommandSpec) {
  return action.type + ':' + action.target
}

export function createDispatcher(registry: ReadonlyMap<string, CommandSpec>, capabilities: CapabilityRegistry) {
  return {
    get suggestions() {
      return Array.from(registry.values())
        .filter(spec => capabilities.available(capabilityId(spec)))
        .map(({ name, description }) => ({ name, description }))
    },
    execute(input: string, signal: AbortSignal) {
      const match = resolveCommand(registry, input)
      if (!match) throw new UserError('没有找到这条命令。输入 /help 查看可用命令。')
      return capabilities.invoke(capabilityId(match.spec), match.argument, signal)
    },
  }
}
