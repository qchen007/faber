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

export type SessionPermission = 'read' | 'project' | 'full'

export class RunPolicy {
  constructor(private permission?: SessionPermission) {}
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
      (!a.isolated && !(this.permission === 'full' && s.capability.startsWith('system-'))) ||
      !a.ceiling.includes(s.effect) ||
      (a.parent && !a.parent.includes(s.effect)) ||
      !a.resources.includes(s.target) ||
      this.denied.has(this.denialKey(s))
    )
      return 'deny'
    // A session can only relax confirmation after the capability and target have been checked.
    if (this.permission) {
      if (s.capability.startsWith('system-') && this.permission !== 'full') return 'deny'
      if (s.effect === 'model' || s.effect === 'read') return 'allow'
      if (this.permission === 'read') return 'deny'
      if (this.permission === 'full') return 'allow'
      if (s.effect === 'check' && s.capability === 'project-check') return 'allow'
      if (
        s.effect === 'write' &&
        ['project-write', 'project-command', 'project-export'].includes(s.capability)
      )
        return 'allow'
      return 'deny'
    }
    if ((s.effect === 'read' && a.selectedRead) || this.grants.has(scopeKey(s))) return 'allow'
    return 'ask'
  }
}
