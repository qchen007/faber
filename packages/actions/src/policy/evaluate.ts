export type Effect = 'model' | 'read' | 'write' | 'check'
export interface Scope {
  subject: string
  capability: string
  version: string
  effect: Effect
  target: string
  purpose: string
  material: string
}
export interface Authority {
  enabled: boolean
  version: string
  ceiling: readonly Effect[]
  resources: readonly string[]
  parent?: readonly Effect[]
  isolated: boolean
  selectedRead?: boolean
}
export function scopeKey(s: Scope) {
  return JSON.stringify([s.subject, s.effect, s.target, s.purpose, s.capability, s.version, s.material])
}

export class RunPolicy {
  private grants = new Set<string>()
  private denied = new Set<string>()
  private denialKey(s: Scope) {
    return JSON.stringify([s.subject, s.effect, s.target, s.purpose])
  }
  clearGrants() {
    this.grants.clear()
  }
  grant(s: Scope) {
    if (s.effect === 'model' || s.effect === 'read') this.grants.add(scopeKey(s))
  }
  revoke(s: Scope) {
    this.grants.delete(scopeKey(s))
    this.denied.add(this.denialKey(s))
  }
  evaluate(s: Scope, a: Authority) {
    if (
      !a.enabled ||
      s.version !== a.version ||
      !a.isolated ||
      !a.ceiling.includes(s.effect) ||
      (a.parent && !a.parent.includes(s.effect)) ||
      !a.resources.includes(s.target) ||
      this.denied.has(this.denialKey(s))
    )
      return 'deny'
    if ((s.effect === 'read' && a.selectedRead) || this.grants.has(scopeKey(s))) return 'allow'
    return 'ask'
  }
}
