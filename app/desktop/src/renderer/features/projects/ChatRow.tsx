import type { Chat, Project } from '@faber/sdk'
import type { ReactNode } from 'react'
import { ChatMenu } from './ChatMenu'
import styles from './ChatRow.module.css'

export interface ChatActions {
  projects: Project[]
  onOpen(id: string): void
  onUpdate(
    id: string,
    patch: Partial<Pick<Chat, 'title' | 'pinned' | 'archived' | 'projectId'>>,
  ): Promise<boolean>
  onDelete(id: string): Promise<boolean>
}

interface Props {
  chat: Chat
  actions: ChatActions
  icon?: ReactNode
  meta?: string
  selected?: boolean
}

export function ChatRow({ chat, actions, icon, meta, selected }: Props) {
  const { id, title } = chat
  return (
    <div className={styles.row} data-selected={selected || undefined}>
      <button
        type="button"
        className={`plain ${styles.label}`}
        aria-label={title}
        aria-description={chat.activity === 'running' ? '运行中' : meta}
        title={title}
        aria-current={selected ? 'page' : undefined}
        onClick={() => actions.onOpen(id)}
      >
        {icon}
        <span>{title}</span>
        {meta && <small className={chat.activity ? styles.status : undefined}>{meta}</small>}
      </button>
      <ChatMenu
        chat={chat}
        projects={actions.projects}
        onRename={(title) => actions.onUpdate(id, { title })}
        onPin={(pinned) => actions.onUpdate(id, { pinned })}
        onMove={(projectId) => actions.onUpdate(id, { projectId })}
        onArchive={(archived) => actions.onUpdate(id, { archived })}
        onDelete={() => actions.onDelete(id)}
      />
    </div>
  )
}
