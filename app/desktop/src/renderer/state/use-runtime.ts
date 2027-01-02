import type { Suggestion } from '@faber/sdk'
import { useCallback, useEffect, useState } from 'react'
import { client } from './client'
import type { Submission } from './submission'
import { useConversation } from './use-conversation'
import { useSubmission } from './use-submission'
import { useWorkspace } from './use-workspace'

export function useRuntime(onAccepted: (request: Submission) => void) {
  const workspace = useWorkspace()
  const { refreshWorkspace } = workspace
  const conversation = useConversation(refreshWorkspace)
  const { active, load, select, running, loading } = conversation
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'offline'>('connecting')
  const [commands, setCommands] = useState<Suggestion[]>([])
  const [persistent, setPersistent] = useState(false)

  const connect = useCallback(
    async (initial: boolean) => {
      setConnection('connecting')
      try {
        const [description, view] = await Promise.all([client.describe(), refreshWorkspace()])
        setCommands(description.commands)
        setPersistent(description.persistent)
        if (initial && view?.latest) select(view.latest.id)
        if (!initial) await load()
        setConnection('connected')
      } catch {
        setConnection('offline')
      }
    },
    [load, select, refreshWorkspace],
  )

  useEffect(() => {
    void connect(true)
  }, [connect])

  const submission = useSubmission(onAccepted, async () => {
    await Promise.all([refreshWorkspace(), load()])
  })
  const offline =
    connection === 'offline' || (connection === 'connected' && (workspace.failed || conversation.failed))
  const ready = connection === 'connected' && !offline
  const canSubmit = ready && !submission.pending && !submission.uncertain

  return {
    ...workspace,
    ...submission,
    commands,
    ready,
    offline,
    persistent,
    reconnect: () => connect(false),
    active,
    select,
    turns: conversation.turns,
    progress: conversation.progress,
    loading,
    activeRun: conversation.activeRun,
    paused: conversation.paused,
    toggleRun: conversation.toggleRun,
    refreshConversation: load,
    canSubmit,
    canSend: canSubmit && !loading && !running,
    retry: (taskId: string) => submission.submit({ source: 'retry', sessionId: active, taskId }),
  }
}
