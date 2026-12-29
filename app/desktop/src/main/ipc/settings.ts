import { ipcMain, nativeTheme, type BrowserWindow } from 'electron'
import { settingsChannel, settingsCommand, type SettingsResponse } from '@faber/protocol'
import { selectBackground } from '../settings/backgrounds'
import type { SettingsStore } from '../settings/store'
import { verifyWindow } from './agent'

export function bindSettings(window: BrowserWindow, url: string, store: SettingsStore) {
  const updateWindow = () => {
    if (window.isDestroyed()) return
    const { colorMode, zoom } = store.current.appearance
    if (nativeTheme.themeSource !== colorMode) nativeTheme.themeSource = colorMode
    if (Math.abs(window.webContents.getZoomFactor() - zoom / 100) > 0.001) {
      window.webContents.setZoomFactor(zoom / 100)
    }
  }
  window.webContents.on('did-finish-load', updateWindow)
  let selecting = false
  ipcMain.handle(settingsChannel, async (event, payload: unknown): Promise<SettingsResponse> => {
    verifyWindow(event, window, url)
    const command = settingsCommand.parse(payload)
    if (command.type === 'get') return store.read()
    if (selecting) return { kind: 'error', message: '请先完成图片选择。' }
    if (command.type === 'selectBackground') {
      selecting = true
      try {
        return await selectBackground(window, store)
      } catch {
        return { kind: 'error', message: '无法导入图片。请选择不超过 12 MB、2400 万像素且边长不超过 8192 px 的 PNG 或 JPEG。' }
      } finally {
        selecting = false
      }
    }
    const result = command.type === 'update'
      ? store.update(command.value)
      : store.replaceImage(null, command.type === 'resetAppearance')
    updateWindow()
    return result
  })
  window.once('closed', () => {
    store.flush()
    ipcMain.removeHandler(settingsChannel)
  })
}
