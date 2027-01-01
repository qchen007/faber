import { ipcMain, type BrowserWindow } from 'electron'
import { modelCommand, modelsChannel, progressChannel, type ModelResponse } from '@faber/protocol'
import type { launchRuntime } from '../processes/runtime'
import { verifyWindow } from './agent'

export function bindModels(window: BrowserWindow, url: string, runtime: ReturnType<typeof launchRuntime>) {
  ipcMain.handle(modelsChannel, async (event, data: unknown): Promise<ModelResponse> => {
    verifyWindow(event, window, url)
    const command = modelCommand.safeParse(data)
    if (!command.success) return { kind: 'error', message: '模型配置字段无效。' }
    return runtime.configure(command.data)
  })
  const unsubscribe = runtime.progress((value) => {
    if (!window.isDestroyed() && window.webContents.getURL() === url)
      window.webContents.send(progressChannel, value)
  })
  window.once('closed', () => {
    unsubscribe()
    ipcMain.removeHandler(modelsChannel)
  })
}
