import type { CommandSpec } from '@faber/commands'

export const help = {
  name: '/help',
  description: '查看可用命令',
  action: { type: 'handler', target: 'system.help' },
} satisfies CommandSpec

export function formatHelp(commands: Iterable<Pick<CommandSpec, 'name' | 'description'>>) {
  return Array.from(commands, ({ name, description }) => name + '    ' + description).join('\n')
}
