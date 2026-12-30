// The unit of selection is a whole interaction (including every tool result).
export interface MessageGroup<T> {
  id: string
  items: T[]
  sources: string[]
  priority: number
  required?: boolean
  summary?: T[]
  history?: boolean
}
export interface WindowBudget {
  window: number
  output: number
  protocol: number
  reserve: number
  inputLimit?: number
}
export function selectGroups<T>(
  groups: MessageGroup<T>[],
  limits: WindowBudget,
  cost: (items: T[]) => number,
  denied: ReadonlySet<string>,
  single = false,
) {
  let left =
    Math.min(limits.window - limits.output - limits.reserve, limits.inputLimit ?? Infinity) - limits.protocol
  if (left < 0) throw new Error('CONTEXT_REQUIRED_TOO_LARGE')
  const included = new Map<string, T[]>()
  const excluded = new Map<string, string>()
  const seen = new Set<string>()
  const sorted = groups
    .slice()
    .sort((a, b) => Number(!!b.required) - Number(!!a.required) || b.priority - a.priority)
  for (const g of sorted) {
    if (seen.has(g.id)) throw new Error('DUPLICATE_GROUP')
    seen.add(g.id)
    if ((single && g.history) || g.sources.some((id) => denied.has(id))) {
      if (g.required) throw new Error('SOURCE_REVOKED')
      excluded.set(g.id, 'restricted')
      continue
    }
    const items = cost(g.items) > left && g.summary ? g.summary : g.items
    const tokens = cost(items)
    if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > left) {
      if (g.required) throw new Error('CONTEXT_REQUIRED_TOO_LARGE')
      excluded.set(g.id, 'budget')
      continue
    }
    included.set(g.id, items)
    left -= tokens
  }
  return {
    left,
    excluded,
    messages: groups.flatMap((g) => included.get(g.id) ?? []),
    sources: [...new Set(groups.filter((g) => included.has(g.id)).flatMap((g) => g.sources))],
  }
}
