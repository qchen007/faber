import { type Appearance, defaultPreferences, type Preferences, type SettingsCommand } from '@faber/sdk'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { client, explain } from './client'

export async function loadSettings() {
  try {
    return await client.settings({ type: 'get' })
  } catch {
    return { value: defaultPreferences(), warning: '本机设置不可用，正在使用默认值。' }
  }
}

export function useSettings(initial: Awaited<ReturnType<typeof loadSettings>>) {
  const [value, setValue] = useState(initial.value)
  const [warning, setWarning] = useState(initial.warning)
  const [error, setError] = useState('')
  const failed = useRef<SettingsCommand | null>(null)
  const [busy, setBusy] = useState(false)
  const current = useRef(value)
  const version = useRef(0)
  const locked = useRef(false)

  async function send(command: SettingsCommand) {
    if (locked.current) return
    const ticket = ++version.current
    const exclusive = command.type !== 'update'
    if (exclusive) {
      locked.current = true
      setBusy(true)
    }
    setError('')
    try {
      const result = await client.settings(command)
      if (version.current !== ticket) return
      setWarning(result.warning)
      if (exclusive) {
        current.current = result.value
        setValue(result.value)
      }
    } catch (cause) {
      if (version.current === ticket) {
        failed.current = command
        setError(explain(cause))
      }
    } finally {
      if (exclusive) {
        locked.current = false
        setBusy(false)
      }
    }
  }

  function update(patch: Partial<Preferences>) {
    if (locked.current) return
    const next = { ...current.current, ...patch }
    current.current = next
    setValue(next)
    void send({ type: 'update', value: next })
  }
  function changeAppearance(patch: Partial<Appearance>) {
    update({ appearance: { ...current.current.appearance, ...patch } })
  }

  const resetZoom = useEffectEvent((event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === '0' && !event.isComposing) {
      event.preventDefault()
      changeAppearance({ zoom: 100 })
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', resetZoom)
    return () => window.removeEventListener('keydown', resetZoom)
  }, [])

  return {
    value,
    busy,
    error,
    warning,
    changeAppearance,
    setPersistHistory: (persistHistory: boolean) => update({ persistHistory }),
    setEnterToSend: (enterToSend: boolean) => update({ enterToSend }),
    retry: () => failed.current && send(failed.current),
    reset: () => send({ type: 'resetAppearance' }),
    selectImage: () => send({ type: 'selectBackground' }),
    removeImage: () => send({ type: 'removeBackground' }),
  }
}

export type SettingsController = ReturnType<typeof useSettings>
