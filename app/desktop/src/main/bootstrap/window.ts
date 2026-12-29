import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, nativeTheme } from 'electron'
import type { SettingsStore } from '../settings/store'
import { bindSettings } from '../ipc/settings'
import { bindModels } from '../ipc/models'
import { bindAgent } from '../ipc/agent'
import type { launchRuntime } from '../processes/runtime'

export function openWindow(runtime: ReturnType<typeof launchRuntime>, settings: SettingsStore) {
  const { colorMode, zoom } = settings.current.appearance
  nativeTheme.themeSource = colorMode
  const window = new BrowserWindow({
    title: 'Faber',
    width: 1180,
    height: 780,
    minWidth: 800,
    minHeight: 560,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#191a24' : '#ffffff',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      zoomFactor: zoom / 100,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  const page = pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href
  const url = new URL(import.meta.env.DEV ? process.env.ELECTRON_RENDERER_URL ?? page : page).href
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  bindAgent(window, url, runtime)
  bindSettings(window, url, settings)
  bindModels(window, url, runtime)
  window.once('ready-to-show', () => window.show())
  void window.loadURL(url)
}
