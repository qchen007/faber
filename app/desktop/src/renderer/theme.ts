import type { Appearance } from '@faber/sdk'
import { type ThemeConfig, theme } from 'antd'
import { fontStack, palette } from './theme/resolve'

export function antTheme(
  id: Appearance['theme'],
  accentColor: string | null,
  typography: Appearance['typography'],
  dark: boolean,
): ThemeConfig {
  const c = palette(id, dark, accentColor)
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: c.accent,
      colorPrimaryHover: c.accentHover,
      colorPrimaryActive: c.accentActive,
      colorPrimaryText: c.accent,
      colorPrimaryBg: c.selected,
      colorLink: c.accent,
      colorText: c.text,
      colorTextSecondary: c.muted,
      colorTextPlaceholder: c.muted,
      colorBgContainer: c.surface,
      colorBgElevated: c.elevated,
      colorBorder: c.inputBorder,
      colorBorderSecondary: c.edge,
      colorError: c.error,
      colorSuccess: c.success,
      colorTextLightSolid: c.onAccent,
      borderRadius: 9,
      fontFamily: fontStack(typography.ui.family),
      fontFamilyCode: fontStack(typography.code.family, true),
      fontSize: typography.ui.size,
      controlHeight: Math.max(36, typography.ui.size * 2 + 6),
    },
    components: {
      Button: { primaryColor: c.onAccent, defaultHoverColor: c.accent },
      Tabs: { itemSelectedColor: c.accent, itemHoverColor: c.accentHover, inkBarColor: c.accent },
      Select: { optionSelectedBg: c.selected },
      Segmented: {
        trackBg: c.sidebar,
        itemSelectedBg: c.elevated,
        itemColor: c.muted,
        itemSelectedColor: c.accent,
      },
    },
  }
}
