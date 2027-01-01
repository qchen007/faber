import type { ModelProgress } from '@faber/sdk'
import { useEffect, useState } from 'react'
import { client } from './client'

// A later tool update may be shorter. A late snapshot must never replace a live update.
export function useProgress(runningKey: string) {
  const [text, setText] = useState<Record<string, string>>({})
  useEffect(() => {
    setText({})
    if (!runningKey || !client.onProgress) return
    let live = true
    const ids = new Set(runningKey.split(','))
    const received = new Set<string>()
    function receive(value: ModelProgress) {
      const { runId } = value
      if (!live || !ids.has(runId)) return
      received.add(runId)
      setText((old) => (old[runId] === value.text ? old : { ...old, [runId]: value.text }))
    }
    const stop = client.onProgress(receive)
    for (const runId of ids) {
      void client
        .models({ type: 'progress', runId })
        .then((result) => {
          if (!received.has(runId) && result.kind === 'progress' && result.value) receive(result.value)
        })
        .catch(() => {
          /* The final run is reloaded through the durable event stream. */
        })
    }
    return () => {
      live = false
      stop()
    }
  }, [runningKey])
  return text
}
