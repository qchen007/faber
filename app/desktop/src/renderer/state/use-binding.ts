import type { Repository } from '@faber/sdk'
import { useCallback, useEffect, useState } from 'react'
import { client } from './client'

export function useBinding(projectId?: string) {
  const [snapshot, setSnapshot] = useState<{ version: number; binding?: Repository }>()
  const [version, reload] = useState(0)
  useEffect(() => {
    let live = true
    setSnapshot(undefined)
    if (projectId)
      void client
        .binding(projectId)
        .then((binding) => {
          if (live) setSnapshot({ version, binding })
        })
        .catch(() => {
          if (live) setSnapshot({ version })
        })
    return () => {
      live = false
    }
  }, [projectId, version])
  return {
    binding:
      snapshot?.version === version && snapshot.binding?.projectId === projectId
        ? snapshot.binding
        : undefined,
    loaded: !!projectId && !!snapshot && snapshot.version === version,
    refresh: useCallback(() => reload((r) => r + 1), []),
  }
}
