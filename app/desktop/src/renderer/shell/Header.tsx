import { ArrowLeftOutlined, MenuUnfoldOutlined, RightOutlined } from '@ant-design/icons'
import type { Project } from '@faber/sdk'
import { Button } from 'antd'

import styles from './Header.module.css'

interface Props {
  collapsed: boolean
  title?: string
  schedule: boolean
  project?: Project
  offline: boolean
  ready: boolean
  hasCommands: boolean
  modelName?: string
  modelReady: boolean
  onModels(): void
  onExpand(): void
  onOpenProject(id: string): void
  onSchedules(): void
  onReconnect(): void
}

export function Header({
  collapsed,
  title,
  schedule,
  project,
  offline,
  ready,
  hasCommands,
  modelName,
  modelReady,
  onModels,
  onExpand,
  onOpenProject,
  onSchedules,
  onReconnect,
}: Props) {
  return (
    <header className={styles.header}>
      {collapsed && (
        <Button type="text" aria-label="展开侧栏" icon={<MenuUnfoldOutlined />} onClick={onExpand} />
      )}
      {title &&
        (schedule ? (
          <Button type="text" size="small" icon={<ArrowLeftOutlined />} onClick={onSchedules}>
            定时任务
          </Button>
        ) : (
          project && (
            <button
              type="button"
              className={`plain ${styles.breadcrumb}`}
              onClick={() => onOpenProject(project.id)}
            >
              {project.name}
              <RightOutlined />
            </button>
          )
        ))}
      {title && <strong>{title}</strong>}
      {offline ? (
        <Button className={styles.reconnect} onClick={onReconnect} danger size="small">
          连接失败，重新连接
        </Button>
      ) : (
        <button
          type="button"
          className={`plain ${styles.status}`}
          data-unavailable={(!!modelName && !modelReady) || undefined}
          title="打开模型设置"
          aria-label={modelName ? undefined : '打开模型设置'}
          onClick={onModels}
        >
          {!ready
            ? '正在连接…'
            : modelReady
              ? modelName
              : modelName
                ? '模型配置异常 · 前往设置'
                : hasCommands
                  ? '本地命令模式'
                  : '暂无可用命令'}
        </button>
      )}
    </header>
  )
}
