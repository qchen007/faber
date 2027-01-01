import { dialog, ipcMain, BrowserWindow } from 'electron'
import { modelCommand, modelsChannel, progressChannel, type ModelResponse } from '@faber/protocol'
import type { Decision, OutboundTarget } from '@faber/actions'
import type { launchRuntime } from '../processes/runtime'
import { verifyWindow } from './agent'

export async function confirmChat(target: OutboundTarget): Promise<Decision> {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (!window || window.isDestroyed()) return 'deny'
  const history = target.historyTurns > 0
  const result = await dialog.showMessageBox(window, {
    type: 'question',
    title: '允许发送聊天文本？',
    message: history ? '允许发送当前消息及此会话的历史对话？' : '允许将当前消息发送到以下模型？',
    detail: [
      target.name,
      target.model,
      target.url,
      '',
      target.codingHistory ? '包含此前 ' + target.historyTurns + ' 轮对话，其中有编程任务的提问和回复，可能包含代码。仅授权本次发送。'
        : history ? '包含此前 ' + target.historyTurns + ' 轮对话，可能包含其他模型的回复。会话授权在应用退出时失效。'
        : '只发送这次输入的文本，不包含历史。',
      ...(target.estimatedTokens ? ['预计输入约 ' + target.estimatedTokens + ' Tokens。'] : []),
      '不发送本地命令、项目文件或草稿。请求可能产生费用。可在模型设置中撤销授权。',
    ].join('\n'),
    buttons: target.codingHistory ? ['取消', '仅本次允许'] :
      ['取消', '仅本次允许', history ? '此会话允许向该连接发送历史' : '允许此连接发送单条消息'],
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
