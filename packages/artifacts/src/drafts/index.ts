import { z } from 'zod'

export const draftKind = z.enum(['skill', 'plugin'])
export const content = z.string().min(1).max(64_000).refine(text => !!text.trim())
export const draft = z.strictObject({ kind: draftKind, content })
export type Draft = z.infer<typeof draft>

export function preview(value: Draft) {
  const title = value.kind === 'skill' ? '技能草稿 · SKILL.md' : '插件草稿 · plugin.json'
  return title + '（未安装）\n\n' + value.content
}
