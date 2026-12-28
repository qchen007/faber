import { parse } from 'yaml'
import { CapabilityRegistry, type Capability } from '@faber/capabilities'
import { capabilityId, registerCommand, createDispatcher, createRegistry } from '@faber/commands'
import { pluginManifest } from '@faber/plugins'
import type { Policy } from '@faber/security'
import { help, formatHelp } from './system/help'
import { version } from './system/version'
import skill from './skill/create.yaml?raw'
import { createSkill } from '../skills/skill-creator/scripts/create'
import creator from '../plugins/plugin-creator/plugin.json'
import create from '../plugins/plugin-creator/commands/create.yaml?raw'
import { createPlugin } from '../plugins/plugin-creator/handlers/create'

export function loadCommands(appVersion: string, policy: Policy, pluginEnabled = true) {
  const capabilities = new CapabilityRegistry(policy)
  const registry = createRegistry([])
  const dispatcher = createDispatcher(registry, capabilities)

  function bind(declaration: unknown, source: string, permissions: string[], execute: Capability['execute']) {
    const spec = registerCommand(registry, declaration)
    capabilities.register({ id: capabilityId(spec), source, permissions, execute })
  }

  bind(help, 'system', [], () => formatHelp(dispatcher.suggestions))
  bind(version, 'system', [], () => 'Faber v' + appVersion)
  bind(parse(skill), 'builtin.skill-creator', [], createSkill)

  // Only statically bundled implementations can be bound to these declarations.
  if (pluginEnabled) {
    const plugin = pluginManifest.parse(creator)
    for (const path of plugin.commands) {
      if (path !== 'commands/create.yaml') throw new Error('未知的内置插件命令')
      bind(parse(create), plugin.name, plugin.permissions, createPlugin)
    }
  }
  return dispatcher
}
