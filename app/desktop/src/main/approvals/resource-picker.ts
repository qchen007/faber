import { dialog, type BrowserWindow } from 'electron'
import { basename } from 'node:path'
import { identify, type SelectedSource } from '@builtin/tools/workspace/read-text'

interface Selection extends SelectedSource {
  sessionId: string
  expiresAt: number
  runId?: string
}
export class ResourcePicker {
  private files = new Map<string, Selection>()
  async pick(window: BrowserWindow, sessionId: string) {
    const answer = await dialog.showOpenDialog(window, {
      title: '选择本次 Agent 可读取的文本文件（外发另行确认）',
      buttonLabel: '允许本次读取',
      properties: ['openFile', 'multiSelections'],
    })
    if (answer.canceled) return []
    if (answer.filePaths.length > 8) throw new Error('最多选择 8 份文件。')
    const fresh = await Promise.all(
      answer.filePaths.map(async (path, i) => ({
        selectionId: crypto.randomUUID(),
        path,
        sessionId,
        identity: await identify(path),
        alias: String.fromCharCode(65 + i),
        expiresAt: Date.now() + 900000,
      })),
    )
    this.clear()
    for (const f of fresh) this.files.set(f.selectionId, f)
    return fresh.map((f) => ({ id: f.selectionId, name: basename(f.path) }))
  }
  resolve(runId: string, sessionId: string, ids: string[]) {
    const files = ids.map((id, i) => {
      const f = this.files.get(id)
      if (!f || f.sessionId !== sessionId || f.expiresAt <= Date.now() || (f.runId && f.runId !== runId))
        throw new Error('请重新选择资料。')
      return { ...f, runId, alias: String.fromCharCode(65 + i) }
    })
    for (const f of files) this.files.set(f.selectionId, f)
    return files
  }
  clear(runId?: string) {
    for (const [id, f] of this.files)
      if ((runId && f.runId === runId) || f.expiresAt <= Date.now()) this.files.delete(id)
  }
}
