import { app, BrowserWindow } from 'electron'
import { openWindow } from './bootstrap/window'
import { launchRuntime } from './processes/runtime'

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.whenReady().then(() => {
    const runtime = launchRuntime()
    openWindow(runtime)
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) openWindow(runtime)
    })
    app.once('before-quit', runtime.stop)
  })
}
