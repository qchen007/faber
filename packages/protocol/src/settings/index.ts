import { z } from 'zod'

export const settingsChannel = 'faber:settings:v1'

const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const font = (min: number, max: number) =>
  z.strictObject({
    family: z
      .string()
      .trim()
      .max(80)
      .regex(/^[\p{L}\p{M}\p{N} ._()-]*$/u),
    size: z.int().min(min).max(max),
  })

export const appearance = z.strictObject({
  colorMode: z.enum(['system', 'light', 'dark']),
  theme: z.enum(['default', 'graphite', 'ocean', 'forest', 'sand']),
  accentColor: color.nullable(),
  background: z.strictObject({
    type: z.enum(['theme', 'color', 'image']),
    color,
    imageId: z.uuid().nullable(),
    blur: z.int().min(0).max(40),
    overlay: z.int().min(0).max(100),
  }),
  typography: z.strictObject({ ui: font(12, 20), content: font(12, 28), code: font(10, 24) }),
  zoom: z.int().min(80).max(150),
})
export type Appearance = z.infer<typeof appearance>
export const preferences = z.strictObject({
  version: z.literal(1),
  enterToSend: z.boolean(),
  showReasoning: z.boolean(),
  appearance,
})
export type Preferences = z.infer<typeof preferences>

export function defaultPreferences(): Preferences {
  return {
    version: 1,
    enterToSend: true,
    showReasoning: true,
    appearance: {
      colorMode: 'system',
      theme: 'default',
      accentColor: null,
      background: { type: 'theme', color: '#ecedf8', imageId: null, blur: 8, overlay: 65 },
      typography: {
        ui: { family: '', size: 14 },
        content: { family: '', size: 16 },
        code: { family: '', size: 14 },
      },
      zoom: 100,
    },
  }
}

export const settingsCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('get') }),
  z.strictObject({ type: z.literal('update'), value: preferences }),
  z.strictObject({ type: z.literal('selectBackground') }),
  z.strictObject({ type: z.literal('removeBackground') }),
  z.strictObject({ type: z.literal('resetAppearance') }),
])
export type SettingsCommand = z.infer<typeof settingsCommand>
export const settingsResponse = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('settings'), value: preferences, warning: z.string().optional() }),
  z.strictObject({ kind: z.literal('error'), message: z.string() }),
])
export type SettingsResponse = z.infer<typeof settingsResponse>
