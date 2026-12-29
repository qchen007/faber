import type { RunEvent } from '@faber/protocol'

// A gap never advances the cursor. Subsequent replay can fill it without a second subscription.
export function eventCursor(runId: string, after: number) {
  let sequence = after
  return {
    get after() { return sequence },
    accept(event: RunEvent) {
      if (event.runId !== runId || event.sequence <= sequence) return 'ignored'
      if (event.sequence !== sequence + 1) return 'gap'
      sequence = event.sequence
      return 'accepted'
    },
  }
}

export function watchEvents(
  current: { runId: string; sequence: number }[],
  replay: (runId: string, after: number) => Promise<RunEvent[]>,
  refresh: (runId: string) => void,
) {
  const cursors = new Map(current.map(run => [run.runId, eventCursor(run.runId, run.sequence)]))
  const reading = new Set<string>()
  return async (event: RunEvent) => {
    const cursor = cursors.get(event.runId)
    if (!cursor) return
    const status = cursor.accept(event)
    if (status === 'ignored') return
    if (status === 'gap') {
      if (reading.has(event.runId)) return
      reading.add(event.runId)
      try {
        for (const item of await replay(event.runId, cursor.after)) cursor.accept(item)
      } catch {
        // The read below recovers the latest state even if backfill is unavailable.
      } finally {
        reading.delete(event.runId)
      }
    }
    refresh(event.runId)
  }
}
