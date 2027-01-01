import {
  CodeOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  FormOutlined,
  LoadingOutlined,
  PlusOutlined,
  PushpinFilled,
  RightOutlined,
} from '@ant-design/icons'
import type { Chat, Project } from '@faber/sdk'
import { Button, Tooltip } from 'antd'
import { useEffect, useState } from 'react'
import { useNameDialog } from './ChatMenu'
import { type ChatActions, ChatRow } from './ChatRow'
import styles from './ProjectTree.module.css'

interface Props {
  actions: ChatActions
  available: Chat[]
  selectedChat?: string
  selectedProject?: string
  projectId?: string
  ready: boolean
  onSave(project: Project): Promise<boolean>
  onOpenProject(id: string): void
  onNewChat(id: string): void
  onWorkbench(): void
}

export function ProjectTree({
  actions,
  available,
  selectedChat,
  selectedProject,
  projectId,
  ready,
  onSave,
  onOpenProject,
  onNewChat,
  onWorkbench,
}: Props) {
  const { projects } = actions
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const nameDialog = useNameDialog()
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

  function createProject() {
    nameDialog('新建项目', '', async (name) => {
      const id = crypto.randomUUID()
      const saved = await onSave({ id, name })
      if (saved) onOpenProject(id)
      return saved
    })
  }

  return (
    <div className={styles.tree}>
      <div className={styles.projectHeader}>
        <h2>项目</h2>
        <Tooltip title="编程工作台">
          <Button
            type="text"
            aria-label="编程工作台"
            icon={<CodeOutlined />}
            disabled={!ready}
            size="small"
            onClick={onWorkbench}
          />
        </Tooltip>
        <Tooltip title="新建项目">
          <Button
            type="text"
            aria-label="新建项目"
            disabled={!ready}
            icon={<PlusOutlined />}
            size="small"
            onClick={createProject}
          />
        </Tooltip>
      </div>
      {!projects.length && (
        <button type="button" className={`plain ${styles.empty}`} disabled={!ready} onClick={createProject}>
          <FolderOutlined />
          创建第一个项目
        </button>
      )}
      {projects.map((p) => {
        const open = expanded.has(p.id)
        return (
          <div key={p.id}>
            <div className={styles.folder} data-selected={p.id === selectedProject || undefined}>
              <button
                type="button"
                className={`plain ${styles.chevron}`}
                aria-label={(open ? '收起' : '展开') + p.name}
                aria-expanded={open}
                onClick={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev)
                    if (open) next.delete(p.id)
                    else next.add(p.id)
                    return next
                  })
                }
              >
                <RightOutlined rotate={open ? 90 : 0} />
              </button>
              <button
                type="button"
                className={`plain ${styles.label}`}
                aria-label={p.name}
                aria-current={p.id === selectedProject ? 'page' : undefined}
                onClick={() => onOpenProject(p.id)}
              >
                {open ? <FolderOpenOutlined /> : <FolderOutlined />}
                <span>{p.name}</span>
              </button>
              {!open && available.some((c) => c.projectId === p.id && isUnread(c)) && (
                <span className={styles.dot} role="img" aria-label="未读" />
              )}
              <Button
                size="small"
                type="text"
                disabled={!ready}
                aria-label={`在 ${p.name} 中新建会话`}
                title="新建会话"
                icon={<FormOutlined />}
                onClick={() => onNewChat(p.id)}
              />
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
    </div>
  )
}
