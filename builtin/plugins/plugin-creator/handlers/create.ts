import { UserError } from '@faber/domain'
import { scaffold } from '../tools/scaffold'
import { previewFiles } from '../tools/package'

export function createPlugin(name: string) {
  if (!name) return '请提供插件名称，例如 /plugin create 周报助手'
  if (name.length > 64) throw new UserError('插件名称最多 64 个字符。')
  return '插件草稿 · plugin.json（未安装）\n\n' + previewFiles(scaffold(name))['plugin.json']
}
