import {
  FolderOpenOutlined,
  FolderOutlined,
  LoadingOutlined,
  PlusCircleOutlined,
  PushpinFilled,
  RightOutlined,
} from '@ant-design/icons'
import type { Chat, Project } from '@faber/sdk'
import { Button, Tooltip } from 'antd'
import { useEffect, useState } from 'react'
import { type ChatActions, ChatRow } from './ChatRow'
import { ProjectDialog } from './ProjectDialog'
import { ProjectMenu } from './ProjectMenu'
import styles from './ProjectTree.module.css'

interface Props {
  actions: ChatActions
  available: Chat[]
  selectedChat?: string
  projectId?: string
  ready: boolean
  onNewChat(id: string): void
  onSaveProject(project: Project): Promise<boolean>
  onRemoveProject(id: string): Promise<boolean>
  onArchiveProject(id: string): Promise<boolean>
  onBound(): void
}

export function ProjectTree({
  actions,
  available,
  selectedChat,
  projectId,
  ready,
  onNewChat,
  onSaveProject,
  onRemoveProject,
  onArchiveProject,
  onBound,
}: Props) {
  const { projects } = actions
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Project>()
  const recent = [...available].sort((a, b) => b.updatedAt - a.updatedAt)
  const [all, setAll] = useState(false)
  const [seen, setSeen] = useState<Record<string, string>>({})
  const isUnread = (chat: Chat) =>
    chat.id !== selectedChat &&
    !!chat.activity &&
    chat.activity !== 'running' &&
    seen[chat.id] !== chat.activity + chat.updatedAt
  const current = available.find((c) => c.id === selectedChat)
  const readKey =
    current?.activity && current.activity !== 'running' ? current.activity + current.updatedAt : ''
  useEffect(() => {
    if (selectedChat)
      setSeen((old) => (old[selectedChat] === readKey ? old : { ...old, [selectedChat]: readKey }))
  }, [selectedChat, readKey])

  useEffect(() => {
    if (projectId) setExpanded((prev) => new Set(prev).add(projectId))
  }, [projectId])

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function row(chat: Chat, shortcut = false) {
    const meta =
      chat.activity === 'approval'
        ? '待授权'
        : chat.activity === 'paused'
          ? '已暂停'
          : shortcut
            ? projects.find((p) => p.id === chat.projectId)?.name
            : undefined
    return (
      <ChatRow
        key={chat.id}
        chat={chat}
        actions={actions}
        selected={chat.id === selectedChat}
        icon={
          isUnread(chat) ? (
            <span className={styles.dot} role="img" aria-label="未读" />
          ) : chat.activity === 'running' ? (
            <LoadingOutlined />
          ) : (
            chat.pinned && <PushpinFilled />
          )
        }
        meta={meta}
      />
    )
  }

  return (
    <div className={styles.tree}>
      <h2>项目</h2>
      {projects.map((p) => {
        const open = expanded.has(p.id)
        const hasActiveChats = available.some((c) => c.projectId === p.id)
        return (
          <div key={p.id}>
            <div className={styles.folder}>
              <button
                type="button"
                className={`plain ${styles.chevron}`}
                aria-label={(open ? '收起' : '展开') + p.name}
                aria-expanded={open}
                onClick={() => toggle(p.id)}
              >
                <RightOutlined rotate={open ? 90 : 0} />
              </button>
              <button
                type="button"
                className={`plain ${styles.label}`}
                aria-label={p.name}
                aria-expanded={open}
                onClick={() => toggle(p.id)}
              >
                {open ? <FolderOpenOutlined /> : <FolderOutlined />}
                <span>{p.name}</span>
              </button>
              {p.pinned && (
                <span className={styles.pin} role="img" aria-label="已置顶">
                  <PushpinFilled />
                </span>
              )}
              {!open && available.some((c) => c.projectId === p.id && isUnread(c)) && (
                <span className={styles.dot} role="img" aria-label="未读" />
              )}
              <div className={styles.rowActions}>
                <ProjectMenu
                  project={p}
                  ready={ready}
                  hasActiveChats={hasActiveChats}
                  onEdit={setEditing}
                  onPin={(project) => onSaveProject({ ...project, pinned: !project.pinned })}
                  onArchive={(project) => onArchiveProject(project.id)}
                  onDelete={(project) => onRemoveProject(project.id)}
                />
                <Tooltip title="新建会话">
                  <Button
                    className={styles.action}
                    size="small"
                    type="text"
                    disabled={!ready}
                    aria-label={`在 ${p.name} 中新建会话`}
                    icon={<PlusCircleOutlined />}
                    onClick={() => onNewChat(p.id)}
                  />
                </Tooltip>
              </div>
            </div>
            {open && (
              <div className={styles.nested}>
                {available.filter((c) => c.projectId === p.id).map((c) => row(c))}
              </div>
            )}
          </div>
        )
      })}
      <h2>最近会话</h2>
      {recent.length ? (
        recent.slice(0, all ? undefined : 10).map((c) => row(c, true))
      ) : (
        <div className={styles.hint}>暂无聊天记录</div>
      )}
      {recent.length > 10 && (
        <Button type="text" size="small" block onClick={() => setAll(!all)}>
          {all ? '收起' : '显示更多'}
        </Button>
      )}
      {editing && (
        <ProjectDialog
          key={editing.id}
          project={editing}
          onSave={onSaveProject}
          onClose={() => setEditing(undefined)}
          onBound={onBound}
        />
      )}
    </div>
  )
}
