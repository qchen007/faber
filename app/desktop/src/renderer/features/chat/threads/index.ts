import type { Entry } from '@faber/sdk'

export interface Thread {
  id: string
  turns: Entry[]
}

export function newThread(): Thread {
  return { id: crypto.randomUUID(), turns: [] }
}

export function restoreThreads(entries: Entry[]): Thread[] {
  const threads = new Map<string, Thread>()
  for (const entry of entries) {
    const id = entry.task.sessionId
    const thread = threads.get(id) ?? { id, turns: [] }
    thread.turns.push(entry)
    threads.delete(id)
    threads.set(id, thread)
  }
  return threads.size ? [...threads.values()].reverse() : [newThread()]
}

// A delayed poll cannot roll back a newer cancellation or overwrite a retry.
export function mergeEntry(threads: Thread[], entry: Entry): Thread[] {
  return threads.map(thread => {
    if (thread.id !== entry.task.sessionId) return thread
    const turns = thread.turns.slice()
    const index = turns.findIndex(item => item.run.runId === entry.run.runId)
    if (index < 0) turns.push(entry)
    else if (turns[index]!.run.sequence < entry.run.sequence) turns[index] = entry
    else return thread
    return { ...thread, turns }
  })
}
