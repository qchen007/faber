import type { PanelTarget } from '@faber/sdk'
import { createContext, type ReactNode, useContext } from 'react'
import { type Resource, resource } from './resources'

interface PanelActions {
  root?: string
  target?: PanelTarget
  open(item: Resource, temporary?: boolean): void
  toggle(): void
  showConversation(): void
  visible: boolean
  choose(): Promise<void>
}
export const PanelContext = createContext<PanelActions | null>(null)
export const FileBase = createContext('')
export function usePanel() {
  return useContext(PanelContext)
}

export function ResourceLink({ value, children }: { value: string; children: ReactNode }) {
  const panel = usePanel()
  const base = useContext(FileBase)
  const target = resource(value, base, panel?.root)
  if (!panel || !target) return <>{children}</>
  return (
    <button type="button" className="plain resource-link" title={value} onClick={() => panel.open(target)}>
      {children}
    </button>
  )
}

// Only link path-like prose. A displayed command is never treated as a command to execute.
const token =
  /(?<![\w.\\/@-])(https?:\/\/[^\s<>"'`，。；）]+|(?:localhost|127\.0\.0\.1):\d+(?:\/[^\s<>，。；）]*)?|(?:[A-Za-z]:[\\/])?(?:\.{1,2}[\\/])?(?:[\w.-]+[\\/])*[\w-][\w.-]*\.(?:tsx?|jsx?|mjs|cjs|py|rs|go|java|mdx?|css|scss|html?|ya?ml|json|toml|txt|csv|png|jpe?g|gif|webp|vue|sql|sh)(?:(?::|#L)\d+(?::\d+)?)?(?![\w.-]))/gi
export function ResourceText({ text }: { text: string }) {
  const panel = usePanel()
  if (!panel) return <>{text}</>
  const parts = text.split(token)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 0 ? (
          part
        ) : (
          <ResourceLink value={part} key={i + part}>
            {part}
          </ResourceLink>
        ),
      )}
    </>
  )
}
