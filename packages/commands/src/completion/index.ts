import type { CommandSpec } from '../spec/command-spec'

export function complete(input: string, commands: readonly Pick<CommandSpec, 'name' | 'description'>[]) {
  return input.startsWith('/') ? commands.filter(({ name }) => name.startsWith(input)) : []
}
