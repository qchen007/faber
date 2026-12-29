import { type ModelCatalog, type ModelCommand, selectedModel } from '@faber/sdk'
import { App } from 'antd'
import { useCallback, useEffect, useRef, useState } from 'react'
import { client, explain } from './client'

export type ModelAction = Exclude<ModelCommand, { type: 'list' | 'progress' }>
export type ModelController = ReturnType<typeof useModels>

export function useModels(visible: boolean) {
  const { message } = App.useApp()
  const [catalog, setCatalog] = useState<ModelCatalog>({
    connections: [],
    defaultId: null,
    canEncrypt: false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const ticket = useRef(0)
  const refresh = useCallback(async () => {
    if (writing.current) return
    const id = ++ticket.current
    try {
      const response = await client.models({ type: 'list' })
      if (ticket.current === id && response.kind === 'catalog') {
        setCatalog(response.catalog)
        setError('')
      }
    } catch (cause) {
      if (ticket.current === id) setError(explain(cause))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    if (visible) void refresh()
  }, [visible, refresh])

  async function execute(command: ModelAction) {
    if (writing.current) return false
    writing.current = true
    ticket.current++
    setBusy(true)
    try {
      const result = await client.models(command)
      if (result.kind !== 'catalog') return false
      setError('')
      setCatalog(result.catalog)
      if (result.message) void message.info({ key: 'models', content: result.message })
      else message.destroy('models')
      return true
    } catch (cause) {
      void message.error({ key: 'models', content: explain(cause) })
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  return { catalog, busy, error, refresh, execute, selected: selectedModel(catalog) }
}
