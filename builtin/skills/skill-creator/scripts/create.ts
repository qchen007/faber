import { ActionError } from '@faber/actions'
import type { Draft } from '@faber/artifacts'
import template from '../templates/basic/SKILL.md.tpl?raw'
import { skillMetadata } from './validate-skill'

export function createSkill(name: string): string | Draft {
  if (!name) return '请提供技能名称，例如 /skill create 代码审查'
  if (name.length > 64) throw new ActionError('技能名称最多 64 个字符。')
  const meta = skillMetadata.parse({ name, description: '当用户请求「' + name + '」时使用。' })
  const draft = template.replace(/{{(name|description)}}/g, (_, key: keyof typeof meta) => JSON.stringify(meta[key]))
  return { kind: 'skill', content: draft }
}
