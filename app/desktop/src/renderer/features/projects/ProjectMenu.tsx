import {
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  PushpinOutlined,
} from '@ant-design/icons'
import type { Project } from '@faber/sdk'
import { App, Button, Dropdown } from 'antd'
import { useState } from 'react'
import { client, explain } from '../../state/client'
import styles from './ProjectTree.module.css'

interface Props {
  project: Project
  ready: boolean
  hasActiveChats: boolean
  onEdit(project: Project): void
  onPin(project: Project): Promise<boolean>
  onArchive(project: Project): Promise<boolean>
  onDelete(project: Project): Promise<boolean>
}

export function ProjectMenu({ project, ready, hasActiveChats, onEdit, onPin, onArchive, onDelete }: Props) {
  const { modal, message } = App.useApp()
  const [open, setOpen] = useState(false)

  return (
    <Dropdown
      onOpenChange={setOpen}
      trigger={['click']}
      placement="bottomRight"
      menu={{
        items: [
          { key: 'edit', label: '编辑项目', icon: <EditOutlined /> },
          { key: 'open', label: '打开项目', icon: <FolderOpenOutlined /> },
          {
            key: 'archive',
            label: '归档项目',
            icon: <InboxOutlined />,
            disabled: !ready || !hasActiveChats,
          },
          { key: 'delete', label: '删除项目', danger: true, icon: <DeleteOutlined /> },
          {
            key: 'pin',
            label: project.pinned ? '取消置顶' : '置顶项目',
            icon: <PushpinOutlined />,
            disabled: !ready,
          },
        ],
        onClick: ({ key }) => {
          if (key === 'edit') onEdit(project)
          else if (key === 'open')
            void client.openWorkspace(project.id).catch((error) => {
              void message.error(explain(error))
            })
          else if (key === 'archive') void onArchive(project)
          else if (key === 'pin') void onPin(project)
          else if (key === 'delete')
            modal.confirm({
              title: '删除项目？',
              content: '移除分组并解除目录绑定，保留会话历史和草稿。原目录中的任务将无法继续或写回。',
              okText: '删除',
              okButtonProps: { danger: true },
              cancelText: '取消',
              async onOk() {
                if (!(await onDelete(project))) throw new Error('remove failed')
              },
            })
        },
      }}
    >
      <Button
        className={styles.action}
        aria-expanded={open}
        type="text"
        size="small"
        aria-label={`管理项目 ${project.name}`}
        icon={<EllipsisOutlined />}
      />
    </Dropdown>
  )
}
