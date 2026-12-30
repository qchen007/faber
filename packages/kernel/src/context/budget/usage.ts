export class UsageLedger {
  private pending = new Map<string, { tokens: number; price: number }>()
  private settled = new Set<string>()
  tokens = 0
  cost = 0
  constructor(
    readonly maxTokens: number,
    readonly maxCost?: number,
  ) {}
  get remaining() {
    return this.maxTokens - this.tokens - [...this.pending.values()].reduce((n, x) => n + x.tokens, 0)
  }
  reserve(key: string, tokens: number, price?: number) {
    if (this.pending.has(key) || this.settled.has(key)) throw new Error('RESERVATION_CONFLICT')
    if (this.maxCost !== undefined && price === undefined) throw new Error('PRICE_UNAVAILABLE')
    const held = [...this.pending.values()].reduce((n, x) => n + x.price * x.tokens, 0)
    if (
      !Number.isSafeInteger(tokens) ||
      tokens < 1 ||
      this.remaining < tokens ||
      (price !== undefined && (!Number.isSafeInteger(price) || price < 0)) ||
      this.cost + held + tokens * (price ?? 0) > (this.maxCost ?? Infinity)
    )
      throw new Error('BUDGET_EXHAUSTED')
    this.pending.set(key, { tokens, price: price ?? 0 })
  }
  release(key: string) {
    this.pending.delete(key)
  }
  settle(key: string, measured?: number) {
    const item = this.pending.get(key)
    if (!item || measured === undefined) return
    if (!Number.isSafeInteger(measured) || measured < 0) throw new Error('INVALID_USAGE')
    this.tokens += measured
    this.cost += item.price * measured
    this.settled.add(key)
    this.pending.delete(key)
  }
}
