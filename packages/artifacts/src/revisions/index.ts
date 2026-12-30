import { z } from 'zod'
import { draft, type Draft } from '../drafts'

export const revision = draft.extend({
  artifactId: z.uuid(),
  revisionId: z.uuid(),
  runId: z.uuid(),
  version: z.int().positive(),
  createdAt: z.int(),
})
export type Revision = Readonly<z.infer<typeof revision>>

export function firstRevision(runId: string, value: Draft): Revision {
  return revision.parse({
    ...value, runId, artifactId: crypto.randomUUID(), revisionId: crypto.randomUUID(),
    version: 1, createdAt: Date.now(),
  })
}

export function revise(base: Revision, content: string): Revision {
  return revision.parse({
    ...base, ...(base.citations && {citations:base.citations.map(c=>({...c,review:true}))}),
    content, version: base.version + 1, revisionId: crypto.randomUUID(), createdAt: Date.now(),
  })
}

// Show a single changed range, preserving all original line endings in the stored text.
export function changedLines(before: string, after: string) {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  return { line: start + 1, removed: a.slice(start, endA), added: b.slice(start, endB) }
}
