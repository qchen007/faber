import { type Entry, isActive, type RunEvent, watchEvents } from '@faber/sdk'
import { App } from 'antd'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { client, explain } from './client'
import { latestReader } from './latest'
import { useProgress } from './use-progress'

export function useConversation(refreshWorkspace: () => Promise<unknown>) {
  const { message } = App.useApp()
  const [active, setActive] = useState<string>(() => crypto.randomUUID())
  const [turns, setTurns] = useState<Entry[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reader] = useState(latestReader)
  const session = useRef(active)

  const load = useCallback(
    () =>
      reader.read(
        () => client.conversation(session.current),
        (entries) => {
          setTurns(entries)
          setFailed(false)
          setLoading(false)
        },
        () => {
          setFailed(true)
          setLoading(false)
        },
      ),
    [reader],
  )

  const select = useCallback(
    (id?: string) => {
      reader.invalidate()
      session.current = id ?? crypto.randomUUID()
      setActive(session.current)
      setTurns([])
      setFailed(false)
      setLoading(!!id)
      if (id) void load()
    },
    [reader, load],
  )

  const running = useMemo(
    () => turns.map((entry) => entry.run).filter((run) => isActive(run.status)),
    [turns],
  )
  const runningKey = running.map((run) => run.runId).join(',')
  const progress = useProgress(
    running
      .filter((run) => run.model && !run.agent?.spec.tools)
      .map((run) => run.runId)
      .join(','),
  )
  const notify = useMemo(() => watchEvents(running, client.events, () => void load()), [running, load])
  const blocked = useRef(new Set<string>())
  const receive = useEffectEvent((event: RunEvent) => {
    // A clock trigger can finish outside the current conversation.
    const waiting =
      isActive(event.status) && !!(event.progress?.approvalId || event.progress?.phase === 'paused')
    if (!isActive(event.status) || waiting !== blocked.current.has(event.runId)) void refreshWorkspace()
    if (waiting) blocked.current.add(event.runId)
    else blocked.current.delete(event.runId)
    if (running.some((run) => run.runId === event.runId)) void notify(event)
    else if (!isActive(event.status) || event.progress) void load()
  })
  useEffect(() => client.subscribe?.(receive), [])
  useEffect(() => {
    if (!runningKey) return
    void load()
    const timer = setInterval(load, client.subscribe ? 15000 : 1000)
    return () => clearInterval(timer)
  }, [load, runningKey])

  const activeRun = running.at(-1)
  const paused = activeRun?.agent?.spec.tools
    ? activeRun.agent.phase === 'paused'
    : !!activeRun && !!progress[activeRun.runId]?.paused
  async function toggleRun() {
    if (activeRun?.status !== 'running') return
    const { runId, agent } = activeRun
    try {
      if (agent?.spec.tools) {
        await client.control(paused ? 'resume' : 'pause', runId, agent.controlVersion)
        await Promise.all([load(), refreshWorkspace()])
      } else if (activeRun.model) {
        await client.models({ type: 'setGenerationPaused', runId, paused: !paused })
      }
    } catch (cause) {
      void message.error(explain(cause))
    }
  }

  return {
    active,
    turns,
    progress,
    loading,
    failed,
    running: !!runningKey,
    activeRun,
    paused,
    select,
    load,
    toggleRun,
  }
}
