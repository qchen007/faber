import type { Appearance } from '@faber/sdk'
import { App as AntApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { type ReactNode, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { antTheme } from '../theme'
import { resolveAppearance } from './resolve'

const scheme = window.matchMedia('(prefers-color-scheme: dark)')
function subscribe(listener: () => void) {
  scheme.addEventListener('change', listener)
  return () => scheme.removeEventListener('change', listener)
}

export function AppearanceProvider({ value, children }: { value: Appearance; children: ReactNode }) {
  const systemDark = useSyncExternalStore(subscribe, () => scheme.matches)
  const { dark, vars, custom } = useMemo(() => resolveAppearance(value, systemDark), [value, systemDark])
  const { theme: id, accentColor, typography } = value
  const theme = useMemo(
    () => antTheme(id, accentColor, typography, dark),
    [id, accentColor, typography, dark],
  )
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.colorScheme = dark ? 'dark' : 'light'
    root.toggleAttribute('data-background', custom)
    for (const [name, token] of Object.entries(vars)) root.style.setProperty(`--${name}`, token)
  }, [vars, dark, custom])

  return (
    <ConfigProvider locale={zhCN} button={{ autoInsertSpace: false }} theme={theme}>
      <AntApp>
        <div data-mode={dark ? 'dark' : 'light'}>{children}</div>
      </AntApp>
    </ConfigProvider>
  )
}
