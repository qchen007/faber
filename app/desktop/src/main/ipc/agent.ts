import { dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { selectRoot, verifyRoot } from '@builtin/tools/workspace/tree'
import {bindLocalPanel} from './local-panel'
import { z } from 'zod'
import { identify, readText } from '@builtin/tools/workspace/read-text'
import {
  folderChannel,
  openProjectChannel,
  citationChannel,
  citationRequest,
  sourcesChannel,
  agentChannel,
  eventChannel,
  externalLink,
  linkChannel,
  protocolCommand,
} from '@faber/protocol'
import type { launchRuntime } from '../processes/runtime'

export function verifyWindow(event: IpcMainInvokeEvent, window: BrowserWindow, url: string) {
  const frame = event.senderFrame
  if (
    !frame ||
    event.sender !== window.webContents ||
    frame !== window.webContents.mainFrame ||
    frame.url !== url
  ) {
    throw new Error('不受信任的请求来源')
  }
}

export function bindAgent(window: BrowserWindow, url: string, runtime: ReturnType<typeof launchRuntime>) {
  bindLocalPanel(window, runtime, (event) => verifyWindow(event, window, url))
  ipcMain.handle(folderChannel, async (event, id: unknown) => {
    verifyWindow(event, window, url)
    const projectId = z.uuid().parse(id)
    const result = await dialog.showOpenDialog(window, {
      title: '绑定本地项目文件夹 · 持续保存目录，项目上下文将发送给所选模型',
      properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const root = await selectRoot(result.filePaths[0])
    verifyWindow(event, window, url)
    return runtime.request({ type: 'bindDirectory', projectId, root })
  })
  ipcMain.handle(openProjectChannel, async (event, id: unknown) => {
    verifyWindow(event, window, url)
    const projectId = z.uuid().parse(id)
    const board = await runtime.request({ type: 'listTasks', projectId, bindingOnly: true })
    if (board.kind !== 'board' || !board.binding) return { kind: 'error', message: '该项目尚未绑定目录。' }
    const { root: path, name, branch, identity } = board.binding
    verifyWindow(event, window, url)
    try {
      await verifyRoot({ path, name, branch, identity })
      if (await shell.openPath(path)) throw new Error('open failed')
    } catch {
      return { kind: 'error', message: '无法打开项目目录，请检查目录位置。' }
    }
    return { kind: 'opened' }
  })
  ipcMain.handle(citationChannel, async (event, params: unknown) => {
    verifyWindow(event, window, url)
    const { artifactId, revisionId, index } = citationRequest.parse(params)
    const data = await runtime.request({ type: 'revisions', artifactId })
    const c =
      data.kind === 'revisions' && data.revisions.find((r) => r.revisionId === revisionId)?.citations?.[index]
    if (!c) return '引用不可用。'
    const selected = await dialog.showOpenDialog(window, {
      title: '选择原始文件 ' + c.source + ' 核对引用（仅本地读取）',
      properties: ['openFile'],
      buttonLabel: '核对并查看片段',
    })
    const path = selected.filePaths[0]
    if (!path || selected.canceled) return ''
    try {
      const result = await readText(
        { alias: c.source, selectionId: crypto.randomUUID(), path, identity: await identify(path) },
        { source: c.source, startLine: c.startLine, lineCount: c.endLine - c.startLine + 1 },
      )
      return result.version === c.version ? result.text : '文件版本不符，无法核对原文。'
    } catch {
      return '原始文件不可用。'
    }
  })
  ipcMain.handle(sourcesChannel, async (event, sessionId: unknown) => {
    verifyWindow(event, window, url)
    try {
      return await runtime.resources.pick(window, z.uuid().parse(sessionId))
    } catch {
      throw new Error('无法选择资料，请选择不超过 8 个普通文本文件。')
    }
  })
  ipcMain.handle(linkChannel, async (event, payload: unknown) => {
    verifyWindow(event, window, url)
    const href = new URL(externalLink.parse(payload)).href
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message: '在系统浏览器中打开外部链接？',
      detail: href,
      buttons: ['取消', '打开'],
      cancelId: 0,
      defaultId: 0,
      noLink: true,
    })
    if (response === 1 && !window.isDestroyed()) await shell.openExternal(href)
  })
  ipcMain.handle(agentChannel, async (event, payload: unknown) => {
    verifyWindow(event, window, url)
    const command = protocolCommand.parse(payload)
    if (command.type === 'reconcileCall') {
      const entry = await runtime.request({ type: 'read', runId: command.runId })
      if (entry.kind !== 'entry' || entry.entry.run.agent?.callId !== command.callId)
        return { kind: 'error', code: 'CONFLICT', message: '待核对记录已变化。' }
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        title: '核对外部操作',
        message: '是否已人工核对本次操作的实际结果？',
        detail:
          '任务 ' +
          entry.entry.task.input.slice(0, 120) +
          '\n调用 ' +
          command.callId +
          '\n确认后将解除重复操作保护。此操作不重做原调用，也不会改变运行终态。',
        buttons: ['保留待核对', '我已核对'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (response !== 1) return entry
      verifyWindow(event, window, url)
    }
    return runtime.request(command)
  })
  const unsubscribe = runtime.subscribe((event) => {
    if (!window.isDestroyed() && window.webContents.getURL() === url) {
      window.webContents.send(eventChannel, event)
    }
  })
  window.once('closed', () => {
    unsubscribe()
    ipcMain.removeHandler(agentChannel)
    ipcMain.removeHandler(linkChannel)
    ipcMain.removeHandler(citationChannel)
    ipcMain.removeHandler(sourcesChannel)
    ipcMain.removeHandler(folderChannel)
    ipcMain.removeHandler(openProjectChannel)
  })
}
