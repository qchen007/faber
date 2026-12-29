import { builtinCommands } from '@builtin/commands'
import { createPolicy, type Policy } from '@faber/actions'
import { CommandCatalog } from '@faber/extensions'
import { createExecutor, type Executor, type Infer } from '@faber/runtime'
import { version } from '../../../../../package.json'

export function loadCommands(appVersion: string, policy: Policy, pluginEnabled = true, infer?: Infer) {
  const commands = builtinCommands(appVersion, () => executor.suggestions, pluginEnabled)
  const executor: Executor = createExecutor(new CommandCatalog(commands), policy, infer)
  return executor
}

export function desktopCommands(infer?: Infer) {
  const policy = createPolicy(new Map([
    ['system', []],
    ['builtin.skill-creator', []],
    ['builtin.plugin-creator', []],
  ]))
  return loadCommands(version, policy, true, infer)
}
