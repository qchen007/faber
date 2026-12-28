import { pluginManifest } from './validate'

// Minimal drafts only contain the manifest. No file system access is needed.
export function previewFiles(manifest: unknown) {
  return { 'plugin.json': JSON.stringify(pluginManifest.parse(manifest), null, 2) }
}
