import { useState } from 'react'
import type { Command, Submission } from '../../state/submission'

type Inputs = Record<string, { text: string; version: number }>

export function edit(inputs: Inputs, id: string, text: string): Inputs {
  return { ...inputs, [id]: { text, version: (inputs[id]?.version ?? 0) + 1 } }
}

export function clearAccepted(inputs: Inputs, request: Submission) {
  if (!('editVersion' in request) || inputs[request.sessionId]?.version !== request.editVersion) return inputs
  return edit(inputs, request.sessionId, '')
}

export function useChatInputs() {
  const [inputs, setInputs] = useState<Inputs>({})
  const [single, setSingle] = useState<Record<string, boolean>>({})
  return {
    single,
    onlyOnce: (id: string, value: boolean) => setSingle((old) => ({ ...old, [id]: value })),
    read: (id: string) => inputs[id] ?? { text: '', version: 0 },
    prepare(sessionId: string, { source, input }: Command): Submission {
      return source === 'shortcut'
        ? { sessionId, input, source }
        : { sessionId, input, source, editVersion: inputs[sessionId]?.version ?? 0 }
    },
    change: (id: string, text: string) => setInputs((previous) => edit(previous, id, text)),
    accept: (request: Submission) => {
      setInputs((previous) => clearAccepted(previous, request))
      if (request.options?.single) setSingle((old) => ({ ...old, [request.sessionId]: false }))
    },
  }
}
