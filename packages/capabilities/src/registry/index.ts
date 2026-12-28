import { UserError } from '@faber/domain'
import type { Access, Policy } from '@faber/security'

export interface Capability extends Access {
  id: string
  execute(argument: string, signal: AbortSignal): string | Promise<string>
}

export class CapabilityRegistry {
  private readonly items = new Map<string, Capability>()

  constructor(private readonly permits: Policy) {}

  register(item: Capability) {
    if (this.items.has(item.id)) throw new Error('能力已注册 ' + item.id)
    this.items.set(item.id, { ...item, permissions: [...item.permissions] })
  }

  available(id: string) {
    const item = this.items.get(id)
    return !!item && this.permits(item)
  }

  invoke(id: string, argument: string, signal: AbortSignal) {
    const item = this.items.get(id)
    if (!item || !this.permits(item)) throw new UserError('该能力未注册或未授权。')
    signal.throwIfAborted()
    return item.execute(argument, signal)
  }
}
