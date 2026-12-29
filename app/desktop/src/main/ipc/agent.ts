import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { agentChannel, eventChannel, protocolCommand } from '@faber/protocol'
import type { launchRuntime } from '../processes/runtime'

export function verifyWindow(event: IpcMainInvokeEvent, window: BrowserWindow, url: string) {
  const frame = event.senderFrame
  if (!frame || event.sender !== window.webContents ||
      frame !== window.webContents.mainFrame || frame.url !== url) {
    throw new Error('不受信任的请求来源')
  }
}

export function bindAgent(window: BrowserWindow, url: string, runtime: ReturnType<typeof launchRuntime>) {
  ipcMain.handle(agentChannel, (event, payload: unknown) => {
    verifyWindow(event, window, url)
    return runtime.request(protocolCommand.parse(payload))
  })
  const unsubscribe = runtime.subscribe(event => {
    if (!window.isDestroyed() && window.webContents.getURL() === url) {
      window.webContents.send(eventChannel, event)
    }
  })
  window.once('closed', () => {
    unsubscribe()
    ipcMain.removeHandler(agentChannel)
  })
}
