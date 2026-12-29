import type { Appearance } from '@faber/sdk'
import { presets } from '../shared/presets'

function rgb(hex: string) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
}

export function mix(a: string, b: string, weight: number) {
  const end = rgb(b)
  return (
    '#' +
    rgb(a)
      .map((c, i) =>
        Math.round(c + ((end[i] ?? c) - c) * weight)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

function luminance(color: string) {
  const weights = [0.2126, 0.7152, 0.0722]
  return rgb(color).reduce((sum, value, index) => {
    const c = value / 255
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    return sum + linear * (weights[index] ?? 0)
  }, 0)
}

export function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05
  const y = luminance(b) + 0.05
  return Math.max(x, y) / Math.min(x, y)
}

function readable(color: string, background: string, dark: boolean) {
  const target = dark ? '#ffffff' : '#000000'
  for (let i = 0; i < 100; i += 2) {
    const sample = mix(color, target, i / 100)
    if (contrast(sample, background) >= 4.55) return sample
  }
  return target
}

export function palette(id: Appearance['theme'], dark: boolean, override: string | null) {
  const preset = presets[id]
  const base = dark ? '#16171e' : '#ffffff'
  const surface = id === 'default' ? (dark ? '#191a24' : base) : mix(base, preset.tint, dark ? 0.065 : 0.025)
  const sidebar = mix(surface, preset.tint, dark ? 0.09 : 0.065)
  const elevated = dark ? mix(surface, '#ffffff', 0.045) : surface
  const text = dark ? '#f2f3fa' : '#212236'
  const raw = override ?? (dark ? preset.dark : preset.light)
  const initial = readable(raw, sidebar, dark)
  const selected = mix(sidebar, initial, dark ? 0.16 : 0.1)
  const accent = readable(initial, selected, dark)
  const muted = readable(dark ? '#c0c4d4' : '#686d82', sidebar, dark)
  const error = dark ? '#ff9b98' : '#b33039'
  const success = dark ? '#80dbb1' : '#136a49'
  return {
    surface,
    sidebar,
    elevated,
    text,
    accent,
    muted,
    error,
    success,
    selected,
    onAccent: dark ? '#111118' : '#ffffff',
    accentHover: mix(accent, dark ? '#ffffff' : '#000000', 0.09),
    accentActive: mix(accent, dark ? '#ffffff' : '#000000', 0.18),
    hover: mix(sidebar, text, 0.05),
    edge: mix(surface, text, dark ? 0.17 : 0.11),
    inputBorder: mix(surface, text, dark ? 0.29 : 0.17),
    scrollThumb: mix(surface, text, 0.23),
    bubble: mix(surface, initial, dark ? 0.16 : 0.09),
    codeBackground: sidebar,
    diffRemoved: mix(surface, error, 0.09),
    diffAdded: mix(surface, success, 0.09),
    shadow: dark ? 'rgb(0 0 0 / 28%)' : 'rgb(38 40 74 / 8%)',
  }
}

export function fontStack(family: string, code = false) {
  const fallback = code
    ? 'Consolas, "SFMono-Regular", monospace'
    : 'system-ui, "Segoe UI", "Microsoft YaHei UI", sans-serif'
  return family ? `"${family}", ${fallback}` : fallback
}

export function resolveAppearance(value: Appearance, systemDark: boolean) {
  const dark = value.colorMode === 'system' ? systemDark : value.colorMode === 'dark'
  const colors = palette(value.theme, dark, value.accentColor)
  const { ui, content, code } = value.typography
  const bg = value.background
  const image = bg.type === 'image' && bg.imageId
  const vars = {
    ...colors,
    uiFont: fontStack(ui.family),
    uiSize: `${ui.size}px`,
    contentFont: fontStack(content.family),
    contentSize: `${content.size}px`,
    codeFont: fontStack(code.family, true),
    codeSize: `${code.size}px`,
    canvas: bg.type === 'color' ? bg.color : colors.surface,
    backgroundImage: image ? `url("faber-background://local/${image}")` : 'none',
    backgroundBlur: `${bg.blur}px`,
    overlay: image ? String(bg.overlay / 100) : '0',
  }
  return { dark, vars, custom: !!image || bg.type === 'color' }
}
