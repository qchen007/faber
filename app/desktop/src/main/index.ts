import { app, BrowserWindow, protocol } from 'electron'
import { SettingsStore } from './settings/store'
import { serveBackground } from './settings/backgrounds'
import { openWindow } from './bootstrap/window'
import { launchRuntime } from './processes/runtime'
import { Vault } from './credentials/vault'
import { ModelsStore } from './models/store'
import { ModelService } from './models/service'
import { confirmChat } from './ipc/models'

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  protocol.registerSchemesAsPrivileged([{ scheme: 'faber-background', privileges: { standard: true, secure: true } }])
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.whenReady().then(async () => {
    const settings = new SettingsStore(app.getPath('userData'))
    serveBackground(settings)
    const directory = app.getPath('userData')
    const models = new ModelsStore(directory, await Vault.open(directory))
    await models.load()
    const runtime = launchRuntime(new ModelService(models, confirmChat),settings.current.persistHistory)
    openWindow(runtime, settings)
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) openWindow(runtime, settings)
    })
    app.once('before-quit', runtime.stop)
    app.once('before-quit', () => settings.flush())
  })
}
