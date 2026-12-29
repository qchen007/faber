import { capabilityId, commandSpec, type CommandSpec } from '@faber/commands'
import { checkConflict } from '../conflicts'

export interface Contribution<T> {
  declaration: unknown
  source: string
  version: string
  permissions: readonly string[]
  execute(argument: string, signal: AbortSignal): T
}

export type Binding<T> = Readonly<Omit<Contribution<T>, 'declaration'> & {
  id: string
  spec: CommandSpec
}>

// Construct a complete snapshot before exposing any binding. Trusted code supplies
// implementations separately from manifests. Never resolve executable paths from user input.
export class CommandCatalog<T> {
  readonly #items = new Map<string, Binding<T>>()
  readonly #disabled = new Set<string>()

  constructor(contributions: readonly Contribution<T>[]) {
    const names = new Set<string>()
    for (const { declaration, source, version, permissions, execute } of contributions) {
      const spec = commandSpec.parse(declaration)
      checkConflict(names, spec.name)
      const id = capabilityId(spec.action)
      if (this.#items.has(id)) throw new Error('能力已注册 ' + id)
      if (!source || !version) throw new Error('缺少来源或版本')
      Object.freeze(spec.action)
      Object.freeze(spec)
      names.add(spec.name)
      this.#items.set(id, Object.freeze({
        id, spec, source, version, permissions: Object.freeze([...permissions]), execute,
      }))
    }
  }

  setEnabled(source: string, enabled: boolean) {
    if (enabled) this.#disabled.delete(source)
    else this.#disabled.add(source)
  }

  get specs(): ReadonlyMap<string, CommandSpec> {
    return new Map(this.enabled().map(({ spec }) => [spec.name, spec]))
  }

  enabled() {
    return [...this.#items.values()].filter(item => !this.#disabled.has(item.source))
  }

  find(id: string) {
    const item = this.#items.get(id)
    if (item && !this.#disabled.has(item.source)) return item
  }
}
