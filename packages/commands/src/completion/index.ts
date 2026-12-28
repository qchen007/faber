import type { CommandSpec } from '../spec/command-spec'

export function complete(input: string, commands: Pick<CommandSpec, 'name' | 'description'>[]) {
  return input.startsWith('/') ? commands.filter(({ name }) => name.startsWith(input)) : []
}
