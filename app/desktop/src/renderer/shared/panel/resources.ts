export type Resource =
  | { kind: 'file'; path: string; line?: number; source?: boolean }
  | { kind: 'web'; url: string; history?: string[]; position?: number }
  | { kind: 'home' | 'log' | 'changes' | 'checks' | 'sources' | 'disk' }

export type Tab = { id: string; item: Resource; temporary: boolean }

export function webAddress(input: string) {
  const value = input.trim()
  const candidate = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(value)
    ? `http://${value}`
    : value
  if (
    !/^https?:\/\//i.test(candidate) ||
    /[\s\\]/.test(candidate) ||
    candidate.length > 2048 ||
    !URL.canParse(candidate)
  )
    return
  const url = new URL(candidate)
  if (url.username || url.password) return
  return url.href
}

export function resource(input: string, base = '', root = ''): Resource | undefined {
  const address = webAddress(input)
  if (address) return { kind: 'web', url: address }
  let text = input.trim().replaceAll('\\', '/')
  if (!text || text.startsWith('#') || text.includes('?') || text.startsWith('//')) return
  const location = /(?:#L|:)(\d{1,8})(?::\d+|-L?\d+)?$/.exec(text)
  if (location) text = text.slice(0, location.index)
  try {
    text = decodeURIComponent(text)
  } catch {
    return
  }
  if (/[\\?#\p{Cc}]/u.test(text)) return
  const prefix = root.replaceAll('\\', '/').replace(/\/$/, '')
  const absolute = /^(?:[a-z]:)?\//i.test(text)
  if (absolute) {
    if (!prefix || !text.startsWith(`${prefix}/`)) return
    text = text.slice(prefix.length + 1)
  }
  if (text.includes(':') || text.length > 512) return
  const parts = absolute || !base ? [] : base.split('/').slice(0, -1)
  for (const part of text.split('/')) {
    if (part === '.') continue
    if (part === '..') {
      if (!parts.length) return
      parts.pop()
    } else if (!part || part.startsWith('.')) return
    else parts.push(part)
  }
  const path = parts.join('/')
  if (!path) return
  return { kind: 'file', path, ...(location && { line: Number(location[1]), source: true }) }
}

export function identity(item: Resource) {
  return item.kind === 'web' ? `web:${item.url}` : item.kind === 'file' ? `file:${item.path}` : item.kind
}

export interface Layout {
  tabs: Tab[]
  active: string
  visible: boolean
  tree: boolean
  width: number
}

export function navigateWeb(layout: Layout, id: string, history: string[], position: number): Layout {
  const url = history[position]
  if (!url || !webAddress(url)) return layout
  const item: Resource = { kind: 'web', url, history, position }
  const active = identity(item)
  if (id !== active && layout.tabs.some((tab) => tab.id === active)) return { ...layout, active }
  return {
    ...layout,
    active,
    tabs: layout.tabs.map((tab) => (tab.id === id ? { ...tab, id: active, item } : tab)),
  }
}

export const initialLayout = (): Layout => ({ tabs: [], active: '', visible: false, tree: true, width: 50 })

export function openResource(layout: Layout, item: Resource, temporary = false): Layout {
  const id = identity(item)
  const tabs = [...layout.tabs]
  const index = tabs.findIndex((t) => t.id === id)
  const prev = tabs[index]
  if (prev) {
    tabs[index] = {
      id,
      item: item.kind === 'file' && item.line ? item : prev.item,
      temporary: prev.temporary && temporary,
    }
  } else {
    const target = temporary ? tabs.findIndex((t) => t.temporary) : -1
    const tab = { id, item, temporary }
    if (target >= 0) tabs[target] = tab
    else if (layout.active === 'home')
      tabs.splice(
        tabs.findIndex((t) => t.id === 'home'),
        1,
        tab,
      )
    else tabs.push(tab)
  }
  return { ...layout, tabs, active: id, visible: true }
}
export function removeResource(layout: Layout, id: string): Layout {
  const index = layout.tabs.findIndex((t) => t.id === id)
  const tabs = layout.tabs.filter((t) => t.id !== id)
  return {
    ...layout,
    tabs,
    active: layout.active === id ? ((tabs[index] ?? tabs.at(-1))?.id ?? '') : layout.active,
    visible: layout.visible && tabs.length > 0,
  }
}
