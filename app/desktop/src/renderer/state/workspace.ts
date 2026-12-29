import type { Chat, Workspace } from '@faber/sdk'

export function workspaceView(data: Workspace) {
  const scheduleById = new Map(data.schedules.map((item) => [item.id, item]))
  const visible: Chat[] = []
  const archived: Chat[] = []
  let latest: Chat | undefined
  for (const chat of data.chats) {
    if (scheduleById.has(chat.id)) continue
    if (chat.archived) archived.push(chat)
    else {
      // Preserve the pinned sidebar order, but restore by last activity.
      visible.push(chat)
      if (!latest || chat.updatedAt > latest.updatedAt) latest = chat
    }
  }
  return { ...data, scheduleById, visible, archived, latest }
}

export type WorkspaceView = ReturnType<typeof workspaceView>

export function projectContents(workspace: WorkspaceView, projectId: string) {
  const members = new Set(
    workspace.chats.filter((chat) => chat.projectId === projectId).map((chat) => chat.id),
  )
  return {
    chats: workspace.visible.filter((chat) => members.has(chat.id)),
    files: workspace.drafts.filter((draft) => members.has(draft.sessionId)),
  }
}
