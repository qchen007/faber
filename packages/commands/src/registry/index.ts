import { commandSpec, type CommandSpec } from '../spec/command-spec'
import { checkConflict } from './conflicts'

export function registerCommand(registry: Map<string, CommandSpec>, declaration: unknown) {
  const command = commandSpec.parse(declaration)
  checkConflict(registry, command.name)
  registry.set(command.name, command)
  return command
}

export function createRegistry(declarations: unknown[]) {
  const registry = new Map<string, CommandSpec>()
  for (const declaration of declarations) registerCommand(registry, declaration)
  return registry
}
