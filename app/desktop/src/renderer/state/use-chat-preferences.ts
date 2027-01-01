import {
  type Chat,
  type ChatPreferences,
  defaultChatPreferences,
  type ModelCatalog,
  type StartOptions,
  selectedModel,
} from '@faber/sdk'
import { useState } from 'react'

export function useChatPreferences(
  active: string,
  chat: Chat | undefined,
  catalog: ModelCatalog,
  save: (id: string, value: ChatPreferences) => Promise<boolean>,
) {
  // A new, unsubmitted chat exists only in this window. Its first request carries the selection.
  const [draft, setDraft] = useState<{ id: string; value: ChatPreferences }>()
  const [saving, setSaving] = useState(false)
  const initial = !chat && draft?.id === active ? draft.value : undefined
  const preferences = chat?.preferences ?? initial ?? defaultChatPreferences
  const choice = preferences.model
  const selected = selectedModel(catalog, choice === 'default' ? catalog.defaultId : choice)
  const unavailable = choice !== 'local' && (choice !== 'default' || !!catalog.defaultId) && !selected?.ready

  async function update(patch: Partial<ChatPreferences>) {
    const value = { ...preferences, ...patch }
    if (!chat) {
      setDraft({ id: active, value })
      return
    }
    setSaving(true)
    try {
      await save(active, value)
    } finally {
      setSaving(false)
    }
  }

  function options(single?: boolean): Extract<StartOptions, { mode?: 'chat' }> | undefined {
    if (!initial && !single) return
    return { ...(initial && { initialPreferences: initial }), ...(single && { single: true }) }
  }
  return { preferences, saving, selected, unavailable, update, options }
}
