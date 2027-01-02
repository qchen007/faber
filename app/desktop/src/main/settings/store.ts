import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultPreferences, preferences, type Preferences, type SettingsResponse } from '@faber/protocol'
import { z } from 'zod'

export function backgroundFile(directory: string, id: string) {
  return join(directory, 'backgrounds', z.uuid().parse(id) + '.png')
}

function decode(parsed: unknown) {
  // Accept an unversioned send preference when importing older settings.
  const legacy = z.strictObject({ enterToSend: z.boolean() }).safeParse(parsed)
  if (legacy.success) return { ...defaultPreferences(), ...legacy.data }
  // Only import current preference fields from disk. IPC validation remains strict.
  const { version, enterToSend, showReasoning, appearance } = z.record(z.string(), z.unknown()).parse(parsed)
  return preferences.parse({ version, enterToSend, showReasoning: showReasoning ?? true, appearance })
}

// The single desktop window owns one small document. Coalesce continuous edits
// and synchronously flush the last snapshot before window destruction.
export class SettingsStore {
  private readonly file: string
  private warning?: string
  private readonly readOnly: boolean = false
  private timer?: ReturnType<typeof setTimeout>
  private pending: ((result: SettingsResponse) => void)[] = []
  private value = defaultPreferences()

  constructor(readonly directory: string) {
    this.file = join(directory, 'settings.json')
    if (!existsSync(this.file)) return
    let raw: string
    try {
      raw = readFileSync(this.file, 'utf8')
    } catch {
      this.readOnly = true
      this.warning = '无法读取本机设置，暂时使用默认值。'
      return
    }
    try {
      const parsed = JSON.parse(raw)
      if (typeof parsed?.version === 'number' && parsed.version > 1) {
        this.readOnly = true
        this.warning = '设置来自更新版本，当前使用默认值，原文件将保留。'
        return
      }
      this.value = decode(parsed)
      const background = this.value.appearance.background
      if (background.imageId && !existsSync(backgroundFile(directory, background.imageId))) {
        background.imageId = null
        if (background.type === 'image') background.type = 'theme'
        this.warning = '背景图片已丢失，请重新选择。'
      }
    } catch {
      try {
        renameSync(this.file, join(directory, 'settings.invalid-' + randomUUID() + '.json'))
        this.warning = '原设置无法读取，已单独备份并恢复默认设置。'
      } catch {
        this.readOnly = true
        this.warning = '无法读取本机设置，暂时使用默认值。'
      }
    }
  }

  get current() {
    return this.value
  }

  read(): SettingsResponse {
    return { kind: 'settings', value: this.value, warning: this.warning }
  }

  update(next: Preferences): Promise<SettingsResponse> {
    if (this.readOnly) return Promise.resolve({ kind: 'error', message: this.warning ?? '无法写入设置。' })
    if (next.appearance.background.imageId !== this.value.appearance.background.imageId) {
      return Promise.resolve({ kind: 'error', message: '背景图片已变化，请重新加载设置。' })
    }
    this.value = next
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 160)
    return new Promise((resolve) => this.pending.push(resolve))
  }

  flush() {
    if (!this.pending.length) return
    clearTimeout(this.timer)
    const result = this.persist(this.value)
    for (const finish of this.pending.splice(0)) finish(result)
  }

  // Image ownership changes only after the new settings have committed.
  replaceImage(id: string | null, reset = false) {
    this.flush()
    const next = structuredClone(this.value)
    const background = next.appearance.background
    const previous = background.imageId
    if (reset) next.appearance = defaultPreferences().appearance
    else {
      background.imageId = id
      if (id) background.type = 'image'
      else if (background.type === 'image') background.type = 'theme'
    }
    const result = this.persist(next)
    const obsolete = result.kind === 'settings' ? previous : id
    if (obsolete && obsolete !== this.value.appearance.background.imageId) {
      try {
        rmSync(backgroundFile(this.directory, obsolete), { force: true })
      } catch {
        this.warning = '无法清理旧的背景图片副本。'
      }
    }
    return result.kind === 'settings' ? this.read() : result
  }

  private persist(next: Preferences): SettingsResponse {
    const temp = this.file + '.' + randomUUID() + '.tmp'
    try {
      if (this.readOnly) throw new Error()
      writeFileSync(temp, JSON.stringify(next, null, 2), { flag: 'wx', mode: 0o600 })
      renameSync(temp, this.file)
      this.value = next
      this.warning = undefined
      return this.read()
    } catch {
      try {
        rmSync(temp, { force: true })
      } catch {
        /* Best effort for incomplete writes. */
      }
      return { kind: 'error', message: '无法保存设置，请检查本机存储空间和写入权限。' }
    }
  }
}
