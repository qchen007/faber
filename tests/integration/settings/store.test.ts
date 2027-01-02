import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backgroundFile, SettingsStore } from '@desktop/main/settings/store'
import { defaultPreferences, settingsCommand } from '@faber/protocol'
import { afterEach, beforeEach, expect, test } from 'vitest'

let directory: string
let file: string
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'faber-settings-'))
  file = join(directory, 'settings.json')
})
afterEach(() => rmSync(directory, { recursive: true, force: true }))

test('忽略废弃的历史开关，保留主题和发送方式', () => {
  const prefs = defaultPreferences()
  prefs.enterToSend = false
  prefs.appearance.theme = 'ocean'
  writeFileSync(file, JSON.stringify({ ...prefs, persistHistory: false }))
  const store = new SettingsStore(directory)
  expect(store.current).toEqual(prefs)
  expect(readdirSync(directory)).toEqual(['settings.json'])
})

test('迁移旧偏好，连续修改只保存最终值，重启后读取', async () => {
  writeFileSync(file, '{"enterToSend":false}')
  const store = new SettingsStore(directory)
  expect(store.current.enterToSend).toBe(false)
  const next = structuredClone(store.current)
  next.appearance.theme = 'ocean'
  const first = store.update(next)
  const last = store.update({ ...next, appearance: { ...next.appearance, zoom: 125 } })
  store.flush()
  expect(await first).toEqual(await last)
  expect(new SettingsStore(directory).current.appearance).toMatchObject({ theme: 'ocean', zoom: 125 })
  expect(readdirSync(directory)).toEqual(['settings.json'])
})

test('旧设置缺少深度思考开关时默认开启，非法类型被拒绝', () => {
  const legacy = Object.fromEntries(
    Object.entries(defaultPreferences()).filter(([key]) => key !== 'showReasoning'),
  )
  writeFileSync(file, JSON.stringify(legacy))
  const store = new SettingsStore(directory)
  expect(store.current).toEqual(defaultPreferences())
  expect(store.current.showReasoning).toBe(true)
  expect(
    settingsCommand.safeParse({ type: 'update', value: { ...defaultPreferences(), showReasoning: 'yes' } })
      .success,
  ).toBe(false)
})

test('损坏的文件隔离后可重新保存，丢失的背景安全回退', async () => {
  writeFileSync(file, '{invalid')
  const store = new SettingsStore(directory)
  expect(store.current).toEqual(defaultPreferences())
  expect(readFileSync(join(directory, readdirSync(directory)[0] ?? ''), 'utf8')).toBe('{invalid')
  expect((await store.update(defaultPreferences())).kind).toBe('settings')
  const prefs = defaultPreferences()
  prefs.appearance.background.type = 'image'
  prefs.appearance.background.imageId = crypto.randomUUID()
  writeFileSync(file, JSON.stringify(prefs))
  expect(new SettingsStore(directory).current.appearance.background).toMatchObject({
    type: 'theme',
    imageId: null,
  })
})

test('保留高版本设置，避免降级后覆盖原数据', async () => {
  const newer = JSON.stringify({ version: 2, future: true })
  writeFileSync(file, newer)
  const store = new SettingsStore(directory)
  expect((await store.update(defaultPreferences())).kind).toBe('error')
  expect(readFileSync(file, 'utf8')).toBe(newer)
})

test('拒绝任意路径、伪造图片引用、非法字号、缩放及 CSS 注入', async () => {
  const store = new SettingsStore(directory)
  const saved = defaultPreferences()
  expect(settingsCommand.safeParse({ type: 'selectBackground', path: 'untrusted.png' }).success).toBe(false)
  for (const patch of [
    { zoom: 151 },
    { theme: 'other' },
    { accentColor: 'url(example)' },
    { background: { ...saved.appearance.background, imageId: '../x' } },
    { typography: { ...saved.appearance.typography, ui: { size: 21, family: 'Arial' } } },
    { typography: { ...saved.appearance.typography, code: { size: 12, family: 'url(example);' } } },
  ]) {
    const value = { ...saved, appearance: { ...saved.appearance, ...patch } }
    expect(settingsCommand.safeParse({ type: 'update', value }).success).toBe(false)
  }
  saved.appearance.background.imageId = crypto.randomUUID()
  expect((await store.update(saved)).kind).toBe('error')
  expect(existsSync(file)).toBe(false)
})

test('保存失败不删除仍在使用的图片，随后允许重试', () => {
  const id = crypto.randomUUID()
  const store = new SettingsStore(directory)
  mkdirSync(join(directory, 'backgrounds'))
  const copy = backgroundFile(directory, id)
  writeFileSync(copy, 'mock')
  mkdirSync(file)
  expect(store.replaceImage(id).kind).toBe('error')
  expect(existsSync(copy)).toBe(false)
  rmSync(file, { recursive: true })
  writeFileSync(copy, 'mock')
  expect(store.replaceImage(id).kind).toBe('settings')
  expect(store.current.appearance.background.imageId).toBe(id)
  rmSync(file)
  mkdirSync(file)
  expect(store.replaceImage(null).kind).toBe('error')
  expect(existsSync(copy)).toBe(true)
  rmSync(file, { recursive: true })
  expect(store.replaceImage(null).kind).toBe('settings')
  expect(existsSync(copy)).toBe(false)
})
