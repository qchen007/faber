import { createHash } from 'node:crypto'
import type { Scope } from '../policy/evaluate'
import { scopeKey } from '../policy/evaluate'

export const fingerprint = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
export interface Challenge {
  approvalId: string
  nonce: string
  digest: string
  expiresAt: number
  title: string
  detail: string
  remember: boolean
}
export interface Consent {
  approvalId: string
  nonce: string
  digest: string
  choice: 'once' | 'scope' | 'deny'
}
export function bindOperation(s: Scope, callId: string, payload: string) {
  return fingerprint(JSON.stringify([scopeKey(s), callId, payload]))
}
export function validDecision(c: Challenge, d: Consent) {
  return (
    Date.now() < c.expiresAt &&
    c.approvalId === d.approvalId &&
    c.nonce === d.nonce &&
    c.digest === d.digest &&
    (d.choice === 'once' || (d.choice === 'scope' && c.remember))
  )
}
