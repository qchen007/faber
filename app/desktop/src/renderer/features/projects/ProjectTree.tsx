import {
  FolderOpenOutlined,
  FolderOutlined,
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
}: Props) {
  const { projects } = actions
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const nameDialog = useNameDialog()
  const recent = available.filter((c) => !c.projectId)

  useEffect(() => {
    if (projectId) setExpanded((prev) => new Set(prev).add(projectId))
  }, [projectId])

  function row(chat: Chat) {
    return (
      <ChatRow
        key={chat.id}
        chat={chat}
        actions={actions}
        selected={chat.id === selectedChat}
        icon={chat.pinned && <PushpinFilled />}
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
      <h2>
        项目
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
      </h2>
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
            </div>
            {open && (
              <div className={styles.nested}>{available.filter((c) => c.projectId === p.id).map(row)}</div>
            )}
          </div>
        )
      })}
      <h2>最近聊天</h2>
      {recent.length ? recent.map(row) : <div className={styles.hint}>暂无聊天记录</div>}
    </div>
  )
}
