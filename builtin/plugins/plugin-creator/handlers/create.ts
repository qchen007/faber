import { ActionError } from '@faber/actions'
import type { Draft } from '@faber/artifacts'
import { scaffold } from '../tools/scaffold'
import { previewFiles } from '../tools/package'

export function createPlugin(name: string): string | Draft {
  if (!name) return '请提供插件名称，例如 /plugin create 周报助手'
  if (name.length > 64) throw new ActionError('插件名称最多 64 个字符。')
  return { kind: 'plugin', content: previewFiles(scaffold(name))['plugin.json'] }
}
