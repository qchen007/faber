import {
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  PushpinOutlined,
} from '@ant-design/icons'
import type { Chat, Project } from '@faber/sdk'
import { App, Button, Dropdown, Input } from 'antd'
import { useState } from 'react'
import styles from './ChatRow.module.css'

export function useNameDialog() {
  const { modal, message } = App.useApp()
  return (label: string, initial: string, save: (name: string) => Promise<boolean>) => {
    let value = initial
    modal.confirm({
      title: label,
      icon: null,
      okText: '保存',
      cancelText: '取消',
      focusable: { autoFocusButton: null },
      content: (
        <Input
          autoFocus
          aria-label={label}
          placeholder="输入名称"
          maxLength={100}
          defaultValue={initial}
          onChange={(event) => {
            value = event.target.value
          }}
        />
      ),
      async onOk() {
        if (!value.trim()) {
          void message.warning('请输入名称')
          throw new Error('empty')
        }
        if (!(await save(value.trim()))) throw new Error('save failed')
      },
    })
  }
}

interface ChatMenuProps {
  chat: Chat
  projects: readonly Project[]
  onRename(title: string): Promise<boolean>
  onMove(projectId: string | null): Promise<boolean>
  onPin(pinned: boolean): Promise<boolean>
  onArchive(archived: boolean): Promise<boolean>
  onDelete(): Promise<boolean>
}

export function ChatMenu({ chat, projects, onRename, onMove, onPin, onArchive, onDelete }: ChatMenuProps) {
  const { modal } = App.useApp()
  const nameDialog = useNameDialog()
  const [open, setOpen] = useState(false)

  return (
    <Dropdown
      onOpenChange={setOpen}
      trigger={['click']}
      placement="bottomLeft"
      menu={{
        subMenuCloseDelay: 0.4,
        items: [
          { key: 'title', label: '重命名', icon: <EditOutlined /> },
          { key: 'pin', label: chat.pinned ? '取消置顶' : '置顶', icon: <PushpinOutlined /> },
          {
            key: 'move',
            label: '移动到项目',
            icon: <FolderOpenOutlined />,
            disabled: !projects.length,
            children: [
              { key: 'none', label: '移出项目', disabled: chat.projectId === null },
              ...projects.map((p) => ({ key: p.id, label: p.name, disabled: p.id === chat.projectId })),
            ],
          },
          { key: 'archive', label: chat.archived ? '取消归档' : '归档', icon: <InboxOutlined /> },
          { type: 'divider' },
          { key: 'delete', label: '删除聊天', danger: true, icon: <DeleteOutlined /> },
        ],
        onClick: ({ key }) => {
          if (key === 'title') nameDialog('重命名聊天', chat.title, onRename)
          else if (key === 'pin') void onPin(!chat.pinned)
          else if (key === 'archive') void onArchive(!chat.archived)
          else if (key === 'delete')
            modal.confirm({
              title: '删除这段聊天？',
              content: '全部消息、运行历史和草稿版本将永久删除。已写入的项目文件会保留。',
              okText: '删除',
              okButtonProps: { danger: true },
              cancelText: '取消',
              async onOk() {
                if (!(await onDelete())) throw new Error('delete failed')
              },
            })
          else void onMove(key === 'none' ? null : key)
        },
      }}
    >
      <Button
        className={styles.more}
        aria-expanded={open}
        type="text"
        size="small"
        aria-label={`管理聊天 ${chat.title}`}
        icon={<EllipsisOutlined />}
      />
    </Dropdown>
  )
}
