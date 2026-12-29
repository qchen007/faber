import { useEffect, useState } from 'react'
import { watchEvents, isActive, RequestError, type Entry, type Suggestion } from '@faber/sdk'
import { mergeEntry, newThread, restoreThreads } from '../features/tasks/threads'
import { client } from './client'

export function useRuntime() {
  const [threads, setThreads] = useState(() => [newThread()])
  const [active, setActive] = useState(threads[0]!.id)
  const [commands, setCommands] = useState<Suggestion[]>([])
  const [persistent, setPersistent] = useState(false)
  const [offline, setOffline] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const thread = threads.find(item => item.id === active)!
  const pending = threads.flatMap(item => item.turns)
    .filter(entry => isActive(entry.run.status)).map(entry => entry.run)
  const pendingKey = pending.map(run => run.runId).join(',')
  const ready = commands.length > 0 && !offline

  useEffect(() => {
    let disposed = false
    async function connect() {
      try {
        const [description, entries] = await Promise.all([client.describe(), client.history()])
        if (disposed) return
        const history = restoreThreads(entries)
        setThreads(history)
        setActive(history[0]!.id)
        setPersistent(description.persistent)
        setCommands(description.commands)
      } catch {
        if (!disposed) setOffline(true)
      }
    }
    void connect()
    return () => { disposed = true }
  }, [])

  useEffect(() => {
    if (!pendingKey) return
    let disposed = false
    const ids = pendingKey.split(',')
    async function refresh(runIds: string[]) {
      try {
        const entries = await Promise.all(runIds.map(client.read))
        if (disposed) return
        setThreads(list => entries.reduce(mergeEntry, list))
      } catch {
        if (!disposed) setOffline(true)
      }
    }
    // Subscribe before the first read so an immediate completion cannot be lost.
    const notify = watchEvents(pending, client.events, id => {
      if (!disposed) void refresh([id])
    })
    const unsubscribe = client.subscribe?.(event => { void notify(event) })
    void refresh(ids)
    const timer = setInterval(() => void refresh(ids), unsubscribe ? 15_000 : 1_000)
    return () => {
      disposed = true
      unsubscribe?.()
      clearInterval(timer)
    }
  }, [pendingKey])

  function startThread() {
    const draft = threads.find(item => !item.turns.length)
    const next = draft ?? newThread()
    if (!draft) setThreads(list => [next, ...list])
    setActive(next.id)
  }

  async function submit(operation: () => Promise<Entry>) {
    setSubmitting(true)
    setError('')
    try {
      const entry = await operation()
      setThreads(list => mergeEntry(list, entry))
    } catch (cause) {
      setError(cause instanceof RequestError ? cause.message : '请求失败，请刷新后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  return {
    threads, active, thread, commands, offline, persistent, ready, error, startThread,
    busy: !ready || submitting || thread.turns.some(entry => isActive(entry.run.status)),
    selectThread: setActive,
    send: (input: string) => submit(() => client.start(input, active)),
    retry: (taskId: string) => submit(() => client.retry(taskId)),
    cancel: (runId: string) => submit(() => client.cancel(runId)),
  }
}
