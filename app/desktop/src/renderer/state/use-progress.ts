import type { ModelProgress } from '@faber/sdk'
import { useEffect, useState } from 'react'
import { client } from './client'

// Snapshots are transient and monotonic. A late read cannot replace a longer live reply.
export function useProgress(runningKey: string) {
  const [text, setText] = useState<Record<string, string>>({})
  useEffect(() => {
    setText({})
    if (!runningKey || !client.onProgress) return
    let live = true
    const ids = new Set(runningKey.split(','))
    function receive(value: ModelProgress) {
      const { runId } = value
      if (live && ids.has(runId))
        setText((old) =>
          (old[runId]?.length ?? 0) >= value.text.length ? old : { ...old, [runId]: value.text },
        )
    }
    const stop = client.onProgress(receive)
    for (const runId of ids) {
      void client
        .models({ type: 'progress', runId })
        .then((result) => {
          if (result.kind === 'progress' && result.value) receive(result.value)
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
