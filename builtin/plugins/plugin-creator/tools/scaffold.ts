import template from '../templates/minimal/plugin.json.tpl?raw'
import { pluginManifest } from './validate'

export function scaffold(name: string) {
  return pluginManifest.parse({ ...JSON.parse(template), name })
}
