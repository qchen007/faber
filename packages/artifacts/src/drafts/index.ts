import { z } from 'zod'

export const draftKind = z.enum(['skill', 'plugin', 'document'])
export const content = z.string().min(1).max(64_000).refine(text => !!text.trim())
export const citation = z.strictObject({
  source: z.string().regex(/^[A-H]$/), version: z.string().length(64),
  startLine:z.int().positive(), endLine:z.int().positive(), digest:z.string().length(64),
  review:z.boolean().optional(),
})
export type Citation = z.infer<typeof citation>
export const draft = z.strictObject({ kind: draftKind, content, citations:z.array(citation).max(128).optional() })
export type Draft = z.infer<typeof draft>

export function preview(value: Draft) {
  if (value.kind === 'document') return value.content
  const title = value.kind === 'skill' ? '技能草稿 · SKILL.md' : '插件草稿 · plugin.json'
  return title + '（未安装）\n\n' + value.content
}
