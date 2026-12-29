import { pluginManifest } from '../manifest'
import type { Contribution } from '../../catalog'

type BundledCommand<T> = Pick<Contribution<T>, 'declaration' | 'execute'>

export function pluginCommands<T>(manifest: unknown, bundled: ReadonlyMap<string, BundledCommand<T>>) {
  const plugin = pluginManifest.parse(manifest)
  return plugin.commands.map(path => {
    const command = bundled.get(path)
    if (!command) throw new Error('未知的内置插件命令')
    return { ...command, source: plugin.name, version: plugin.version, permissions: plugin.permissions }
  })
}
