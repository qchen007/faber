import type { Appearance } from '@faber/sdk'

export const presets = {
  default: { name: '默认紫', light: '#5854cb', dark: '#aaa5ff', tint: '#706acb' },
  graphite: { name: '石墨灰', light: '#525866', dark: '#b1becc', tint: '#78818a' },
  ocean: { name: '海洋蓝', light: '#2563eb', dark: '#84b9ff', tint: '#3989c6' },
  forest: { name: '森林绿', light: '#15805d', dark: '#66dab0', tint: '#389f76' },
  sand: { name: '暖砂', light: '#a6612c', dark: '#f9b981', tint: '#ce9149' },
} satisfies Record<Appearance['theme'], { name: string; light: string; dark: string; tint: string }>

export const themeIds = Object.keys(presets) as Appearance['theme'][]
