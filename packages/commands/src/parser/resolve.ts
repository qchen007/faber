import type { CommandSpec } from '../spec/command-spec'
import { tokenize } from './tokenize'

export function resolveCommand(registry: ReadonlyMap<string, CommandSpec>, input: string) {
  const normalized = tokenize(input).join(' ')
  let match: CommandSpec | undefined
  for (const spec of registry.values()) {
    if (normalized !== spec.name && !normalized.startsWith(spec.name + ' ')) continue
    if (!match || spec.name.length > match.name.length) match = spec
  }
  if (match) return { spec: match, argument: normalized.slice(match.name.length).trimStart() }
}
