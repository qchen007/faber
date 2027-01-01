import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { panelChannel, panelRequest, type PanelResponse } from '@faber/protocol'
import type { WorkspaceRoot } from '@faber/runtime/domain'
import { listDirectory, previewFile, selectRoot, verifyRoot } from '@builtin/tools/workspace/tree'
import type { launchRuntime } from '../processes/runtime'

// The renderer may request a terminal for a selected folder, but cannot supply an executable or command.
function launchTerminal(cwd: string) {
  const [executable, args]: [string, string[]] =
    process.platform === 'win32'
      ? [
          join(
            process.env.SystemRoot ?? 'C:\\Windows',
            'System32',
            'WindowsPowerShell',
            'v1.0',
            'powershell.exe',
          ),
          ['-NoLogo', '-NoProfile', '-NoExit'],
        ]
      : process.platform === 'darwin'
        ? ['/usr/bin/open', ['-a', 'Terminal', cwd]]
        : ['/usr/bin/x-terminal-emulator', []]
  return new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, { cwd, detached: true, stdio: 'ignore', shell: false })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

export function bindLocalPanel(
  window: BrowserWindow,
  runtime: ReturnType<typeof launchRuntime>,
  verify: (event: IpcMainInvokeEvent) => void,
) {
  const previews = new Map<string, WorkspaceRoot>()
  ipcMain.handle(panelChannel, async (event, raw: unknown): Promise<PanelResponse> => {
    verify(event)
    const command = panelRequest.parse(raw)
    try {
      if (command.type === 'pick') {
        const selected = await dialog.showOpenDialog(window, {
          title: '为当前会话选择本地预览目录 · 仅在本机查看',
          properties: ['openDirectory'],
        })
        if (selected.canceled || !selected.filePaths[0]) return { kind: 'cancelled' }
        const root = await selectRoot(selected.filePaths[0])
        verify(event)
        const id = randomUUID()
        previews.set(id, root)
        return { kind: 'local', id, name: root.name }
      }
      const { target } = command
      async function resolveTarget() {
        verify(event)
        if (target.kind === 'local') return previews.get(target.id)
        const board = await runtime.request({ type: 'listTasks', projectId: target.projectId, bindingOnly: true })
        if (board.kind !== 'board' || board.binding?.bindingId !== target.bindingId ||
            board.binding.generation !== target.generation) throw new Error()
        const { root: path, name, branch, identity } = board.binding
        return { path, name, branch, identity }
      }
      const root = await resolveTarget()
      if (!root) throw new Error()
      if (command.type === 'terminal') {
        const answer = await dialog.showMessageBox(window, {
          type: 'question',
          message: '在此目录打开系统终端？',
          detail: root.path + '\n终端以当前用户权限运行，不会自动执行会话中的命令。',
          buttons: ['取消', '打开终端'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
        if (answer.response !== 1) return { kind: 'cancelled' }
        await resolveTarget()
        await verifyRoot(root)
        await launchTerminal(root.path)
        return { kind: 'opened' }
      }
      const result =
        command.type === 'list'
          ? { kind: 'folder' as const, items: await listDirectory(root, command.path) }
          : await previewFile(root, command.path)
      await resolveTarget()
      return result
    } catch {
      return {
        kind: 'error',
        message:
          command.type === 'terminal'
            ? '无法打开系统终端，请检查目录位置与终端安装。'
            : '无法预览。请检查目录位置、忽略规则、文件类型和大小。',
      }
    }
  })
  window.once('closed', () => {
    ipcMain.removeHandler(panelChannel)
    previews.clear()
  })
}
