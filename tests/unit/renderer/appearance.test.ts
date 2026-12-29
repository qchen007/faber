import { themeIds } from '@desktop/renderer/shared/presets'
import { contrast, palette, resolveAppearance } from '@desktop/renderer/theme/resolve'
import { defaultPreferences } from '@faber/sdk'
import { expect, test } from 'vitest'

test('五套主题的文字在明暗和极端强调色下仍保持可读', () => {
  for (const id of themeIds) {
    for (const dark of [true, false]) {
      for (const accent of [null, '#000000', '#ffffff', '#ffff00', '#757575', '#d3404c']) {
        const c = palette(id, dark, accent)
        for (const [foreground, background] of [
          [c.text, c.surface],
          [c.text, c.bubble],
          [c.muted, c.sidebar],
          [c.muted, c.surface],
          [c.accent, c.selected],
          [c.onAccent, c.accent],
          [c.error, c.diffRemoved],
          [c.success, c.diffAdded],
        ] as const) {
          expect(
            contrast(foreground, background),
            `${id}: ${foreground} / ${background}`,
          ).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  }
})

test('跟随系统与手动模式独立解析，选择纯色隐藏已保存的图片', () => {
  const a = defaultPreferences().appearance
  expect(resolveAppearance(a, true).dark).toBe(true)
  expect(resolveAppearance(a, false).dark).toBe(false)
  a.colorMode = 'light'
  expect(resolveAppearance(a, true).dark).toBe(false)
  a.colorMode = 'dark'
  a.background.type = 'color'
  a.background.imageId = crypto.randomUUID()
  const { dark, vars } = resolveAppearance(a, false)
  expect(dark).toBe(true)
  expect(vars.canvas).toBe(a.background.color)
  expect(vars.backgroundImage).toBe('none')
  expect(vars.overlay).toBe('0')
})
