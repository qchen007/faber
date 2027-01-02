import type { Chat, ChatPreferences, Project, Schedule, WorkspaceChange } from '@faber/sdk'
import { App } from 'antd'
import { useCallback, useState } from 'react'
import { client, explain } from './client'
import { latestReader } from './latest'
import { type WorkspaceView, workspaceView } from './workspace'

export function useWorkspace() {
  const { message } = App.useApp()
  const [reader] = useState(latestReader)
  const [workspace, setWorkspace] = useState(() =>
    workspaceView({ chats: [], projects: [], drafts: [], schedules: [] }),
  )
  const [failed, setFailed] = useState(false)

  const apply = useCallback((view: WorkspaceView) => {
    setWorkspace(view)
    setFailed(false)
  }, [])

  const refreshWorkspace = useCallback(
    () =>
      reader.read(
        async () => workspaceView(await client.workspace()),
        apply,
        () => setFailed(true),
      ),
    [reader, apply],
  )

  async function change(action: WorkspaceChange) {
    const result = await reader.read(
      async () => {
        try {
          return workspaceView(await client.workspace(action))
        } catch (cause) {
          void message.error(explain(cause))
          throw cause
        }
      },
      apply,
      () => {
        void refreshWorkspace()
      },
    )
    return !!result
  }

  return {
    workspace,
    refreshWorkspace,
    failed,
    async createProject() {
      const id = crypto.randomUUID()
      try {
        const board = await client.pickWorkspace(id)
        if (!board?.binding) return
        await refreshWorkspace()
        return id
      } catch (cause) {
        void message.error(explain(cause))
      }
    },
    saveProject: (project: Project) => change({ type: 'saveProject', project }),
    removeProject: (id: string) => change({ type: 'removeProject', id }),
    archiveProject: (id: string, archived: boolean) => change({ type: 'archiveProject', id, archived }),
    createChat: (projectId: string, id: string) => change({ type: 'createChat', projectId, id }),
    configureChat: (id: string, preferences: ChatPreferences) =>
      change({ type: 'configureChat', id, preferences }),
    resetContext: (id: string) => change({ type: 'resetContext', id }),
    updateChat: (id: string, patch: Partial<Pick<Chat, 'projectId' | 'title' | 'pinned' | 'archived'>>) =>
      change({ type: 'updateChat', id, ...patch }),
    deleteChat: (id: string) => change({ type: 'deleteChat', id }),
    saveSchedule: (schedule: Schedule) => change({ type: 'saveSchedule', schedule }),
    removeSchedule: (id: string) => change({ type: 'removeSchedule', id }),
  }
}
