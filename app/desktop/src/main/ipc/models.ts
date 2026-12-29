import { dialog, ipcMain, BrowserWindow } from 'electron'
import { modelCommand, modelsChannel, progressChannel, type ModelResponse } from '@faber/protocol'
import type { Decision, OutboundTarget } from '@faber/actions'
import type { launchRuntime } from '../processes/runtime'
import { verifyWindow } from './agent'

export async function confirmChat(target: OutboundTarget): Promise<Decision> {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (!window || window.isDestroyed()) return 'deny'
  const result = await dialog.showMessageBox(window, {
    type: 'question',
    title: '允许发送聊天文本？',
    message: '允许将当前消息发送到以下模型？',
    detail: [
      target.name,
      target.model,
      target.url,
      '',
      '只发送这次输入的文本，不包含历史、项目文件或草稿。请求可能产生费用。可在模型设置中撤销连接授权。',
    ].join('\n'),
    buttons: ['取消', '仅本次允许', '允许此连接发送聊天文本'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  })
  return result.response === 2 ? 'remember' : result.response === 1 ? 'once' : 'deny'
}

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
