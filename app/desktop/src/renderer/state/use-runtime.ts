import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from 'antd'
import { isActive, RequestError, watchEvents, type Entry, type Suggestion, type Workspace, type WorkspaceChange } from '@faber/sdk'
import { client } from './client'

const empty: Workspace = { projects: [], chats: [], drafts: [], schedules: [] }
const explain = (cause: unknown) => cause instanceof RequestError ? cause.message : '请求失败，请检查本地运行进程。'

export function useRuntime() {
  const { message } = App.useApp()
  const [workspace, setWorkspace] = useState<Workspace>(empty)
  const [commands, setCommands] = useState<Suggestion[]>([])
  const [persistent, setPersistent] = useState(false)
  const [offline, setOffline] = useState(false)
  const [active, setActive] = useState<string>(() => crypto.randomUUID())
  const [turns, setTurns] = useState<Entry[]>([])
  const [pending, setPending] = useState(false)
  const [loading, setLoading] = useState(false)
  const chatId = useRef(active)
  const version = useRef(0)
  const listVersion = useRef(0)

  const sync = useCallback(async (change?: WorkspaceChange) => {
    const ticket = ++listVersion.current
    try {
      const data = await client.workspace(change)
      if (ticket === listVersion.current) {
        setWorkspace(data)
        setOffline(false)
      }
      return data
    } catch (cause) {
      if (change) void message.error(explain(cause))
      if (!change && ticket === listVersion.current) setOffline(true)
    }
  }, [message])

  const load = useCallback(async () => {
    const ticket = ++version.current
    try {
      const entries = await client.conversation(chatId.current)
      if (ticket === version.current) {
        setTurns(entries)
        setOffline(false)
      }
    } catch {
      if (ticket === version.current) setOffline(true)
    } finally {
      if (ticket === version.current) setLoading(false)
    }
  }, [])

  const select = useCallback((id?: string) => {
    chatId.current = id ?? crypto.randomUUID()
    setActive(chatId.current)
    setTurns([])
    setLoading(!!id)
    version.current++
    if (id) void load()
  }, [load])

  const connect = useCallback(async (initial: boolean) => {
    try {
      const [description, data] = await Promise.all([client.describe(), sync()])
      if (!data) return
      setCommands(description.commands)
      setPersistent(description.persistent)
      if (initial) {
        const scheduled = new Set(data.schedules.map(s => s.id))
        const recent = data.chats.filter(c => !c.archived && !scheduled.has(c.id))
          .sort((a, b) => b.updatedAt - a.updatedAt)[0]
        if (recent) select(recent.id)
      } else await load()
    } catch {
      setOffline(true)
    }
  }, [load, select, sync])

  useEffect(() => { void connect(true) }, [connect])

  const running = turns.filter(entry => isActive(entry.run.status)).map(entry => entry.run)
  const runningKey = running.map(item => item.runId).join(',')
  useEffect(() => {
    let disposed = false
    const refresh = () => { if (!disposed) void load() }
    const notify = watchEvents(running, client.events, refresh)
    const unsubscribe = client.subscribe?.(event => {
      // A clock trigger can start outside the open chat. Reconcile the index even in that case.
      if (!isActive(event.status)) void sync()
      if (running.some(item => item.runId === event.runId)) void notify(event)
      else if (!isActive(event.status)) refresh()
    })
    const timer = runningKey ? setInterval(refresh, unsubscribe ? 15000 : 1000) : undefined
    if (runningKey) refresh()
    return () => { disposed = true; unsubscribe?.(); clearInterval(timer) }
  }, [load, sync, runningKey])

  const inFlight = useRef(false)
  const [uncertain, setUncertain] = useState<{ id: string; input?: string; operation(): Promise<Entry> }>()
  async function submit(id: string, operation: () => Promise<Entry>, input?: string) {
    if (inFlight.current) return false
    inFlight.current = true
    setPending(true)
    try {
      await operation()
      setUncertain(undefined)
      await Promise.all([sync(), load()])
      return true
    } catch (cause) {
      if (cause instanceof RequestError && cause.code === 'TIMEOUT') setUncertain({ id, operation, input })
      else {
        setUncertain(undefined)
        void message.error(explain(cause))
      }
      return false
    } finally {
      setPending(false)
      inFlight.current = false
    }
  }

  function send(input: string, id = active) {
    const key = crypto.randomUUID()
    return submit(id, () => client.start(input, id, key), input)
  }

  function retry(taskId: string) {
    const key = crypto.randomUUID()
    return submit(active, () => client.retry(taskId, key))
  }

  async function cancel(runId: string) {
    try { await client.cancel(runId); await load() }
    catch (cause) { void message.error(explain(cause)) }
  }

  const ready = !!commands.length && !offline
  return {
    workspace, commands, persistent, offline, ready, active, turns, select, loading,
    busy: !ready || pending || loading || !!runningKey || !!uncertain,
    send, retry, cancel, sync, uncertain, pending,
    reconcile: () => uncertain && submit(uncertain.id, uncertain.operation, uncertain.input),
    reconnect: () => connect(false),
  }
}

export type DesktopRuntime = ReturnType<typeof useRuntime>
