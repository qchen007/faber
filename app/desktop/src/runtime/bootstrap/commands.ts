import { loadCommands } from '@builtin/commands'
import { createPolicy } from '@faber/security'
import { version } from '../../../../../package.json'

export function desktopCommands() {
  const policy = createPolicy(new Map([
    ['system', []],
    ['builtin.skill-creator', []],
    ['builtin.plugin-creator', []],
  ]))
  return loadCommands(version, policy)
}
