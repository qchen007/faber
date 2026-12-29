import { parse } from 'yaml'
import { pluginCommands, type Contribution } from '@faber/extensions'
import type { Draft } from '@faber/artifacts'
import type { CommandSpec } from '@faber/commands'
import { help, formatHelp } from './system/help'
import { version } from './system/version'
import skill from './skill/create.yaml?raw'
import { createSkill } from '../skills/skill-creator/scripts/create'
import creator from '../plugins/plugin-creator/plugin.json'
import create from '../plugins/plugin-creator/commands/create.yaml?raw'
import { createPlugin } from '../plugins/plugin-creator/handlers/create'

export function builtinCommands(
  appVersion: string,
  describe: () => Iterable<Pick<CommandSpec, 'name' | 'description'>>,
  pluginEnabled = true,
) {
  const system = { source: 'system', version: appVersion, permissions: [] }
  const commands: Contribution<string | Draft>[] = [
    { ...system, declaration: help, execute: () => formatHelp(describe()) },
    { ...system, declaration: version, execute: () => 'Faber v' + appVersion },
    {
      declaration: parse(skill), source: 'builtin.skill-creator', version: appVersion,
      permissions: [], execute: createSkill,
    },
  ]
  if (pluginEnabled) {
    commands.push(...pluginCommands(creator, new Map([
      ['commands/create.yaml', { declaration: parse(create), execute: createPlugin }],
    ])))
  }
  return commands
}
