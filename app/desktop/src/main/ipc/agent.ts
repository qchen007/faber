import { dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { agentChannel, eventChannel, externalLink, linkChannel, protocolCommand } from '@faber/protocol'
import type { launchRuntime } from '../processes/runtime'

export function verifyWindow(event: IpcMainInvokeEvent, window: BrowserWindow, url: string) {
  const frame = event.senderFrame
  if (!frame || event.sender !== window.webContents ||
      frame !== window.webContents.mainFrame || frame.url !== url) {
    throw new Error('不受信任的请求来源')
  }
}

export function bindAgent(window: BrowserWindow, url: string, runtime: ReturnType<typeof launchRuntime>) {
  ipcMain.handle(linkChannel, async (event, payload: unknown) => {
    verifyWindow(event, window, url)
    const href = new URL(externalLink.parse(payload)).href
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', message: '在系统浏览器中打开外部链接？', detail: href,
      buttons: ['取消', '打开'], cancelId: 0, defaultId: 0, noLink: true,
    })
    if (response === 1 && !window.isDestroyed()) await shell.openExternal(href)
  })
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
    ipcMain.removeHandler(linkChannel)
  })
}
