import { UserError } from '@faber/domain'
import template from '../templates/basic/SKILL.md.tpl?raw'
import { skillMetadata } from './validate-skill'

export function createSkill(name: string) {
  if (!name) return '请提供技能名称，例如 /skill create 代码审查'
  if (name.length > 64) throw new UserError('技能名称最多 64 个字符。')
  const meta = skillMetadata.parse({ name, description: '当用户请求「' + name + '」时使用。' })
  const draft = template.replace(/{{(name|description)}}/g, (_, key: keyof typeof meta) => JSON.stringify(meta[key]))
  return '技能草稿 · SKILL.md（未安装）\n\n' + draft
}
