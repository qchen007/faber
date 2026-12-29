import { resolveCommand } from '../parser/resolve'
import type { CommandSpec } from '../spec/command-spec'

export type Intent =
  | { kind: 'prompt'; input: string }
  | { kind: 'command'; spec: CommandSpec; argument: string }
  | { kind: 'unknown' }

// Unknown slash commands must never fall through to a configured provider.
export function parseIntent(input: string, specs: ReadonlyMap<string, CommandSpec>): Intent {
  if (!input.trimStart().startsWith('/')) return { kind: 'prompt', input }
  const match = resolveCommand(specs, input)
  return match ? { kind: 'command', ...match } : { kind: 'unknown' }
}
