import type { Citation } from '../drafts'

export function assessCitations(text: string, evidence: readonly Citation[], required: string[]) {
  const cited: Citation[] = []
  const invalid: string[] = []
  for (const match of text.matchAll(/\[([A-Z]):(\d+)-(\d+)\]/g)) {
    const item = evidence.find(
      (c) => c.source === match[1] && c.startLine === Number(match[2]) && c.endLine === Number(match[3]),
    )
    if (!item) invalid.push(match[0])
    else if (!cited.includes(item)) cited.push(item)
  }
  return { cited, invalid, missing: required.filter((source) => !cited.some((c) => c.source === source)) }
}
