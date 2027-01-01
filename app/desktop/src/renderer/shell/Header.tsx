import { ArrowLeftOutlined, DownOutlined, MenuUnfoldOutlined, SettingOutlined } from '@ant-design/icons'
import { type ModelCatalog, usable } from '@faber/sdk'
import { Button, Dropdown } from 'antd'
import { type ReactNode, useMemo } from 'react'
import styles from './Header.module.css'

interface Props {
  collapsed: boolean
  title?: string
  schedule: boolean
  offline: boolean
  onExpand(): void
  onSchedules(): void
  onReconnect(): void
  children?: ReactNode
}
export function Header({
  collapsed,
  title,
  schedule,
  offline,
  onExpand,
  onSchedules,
  onReconnect,
  children,
}: Props) {
  return (
    <header className={styles.header}>
      {collapsed && (
        <Button type="text" aria-label="展开侧栏" icon={<MenuUnfoldOutlined />} onClick={onExpand} />
      )}
      {schedule && (
        <Button type="text" size="small" icon={<ArrowLeftOutlined />} onClick={onSchedules}>
          定时任务
        </Button>
      )}
      {title && <strong>{title}</strong>}
      {offline && (
        <Button className={styles.reconnect} onClick={onReconnect} danger size="small">
          连接失败，重新连接
        </Button>
      )}
      <div className={styles.actions}>{children}</div>
    </header>
  )
}

interface ModelProps {
  ready: boolean
  hasCommands: boolean
  modelName?: string
  modelReady: boolean
  catalog: ModelCatalog
  choice: string
  changing: boolean
  onModel(id: string): void
  onModels(): void
}
export function ModelPicker({
  ready,
  hasCommands,
  modelName,
  modelReady,
  catalog,
  choice,
  changing,
  onModel,
  onModels,
}: ModelProps) {
  const groups = useMemo(
    () =>
      catalog.connections
        .map((connection) => ({
          type: 'group' as const,
          key: connection.id,
          label: connection.name,
          children: connection.models
            .filter((m) => usable(connection, m))
            .map((m) => ({ key: m.id, label: m.displayName })),
        }))
        .filter((group) => group.children.length),
    [catalog.connections],
  )
  const choose = ready && (groups.length || choice !== 'default')

  return choose ? (
    <div className={styles.picker}>
      <Dropdown
        trigger={['click']}
        disabled={changing}
        menu={{
          selectable: true,
          selectedKeys: [choice],
          style: { maxHeight: '60vh', maxWidth: '65vw', overflow: 'auto' },
          onClick: ({ key }) => onModel(key),
          items: [
            { key: 'default', label: '跟随默认模型' },
            ...groups,
            { type: 'divider' },
            { key: 'local', label: '仅使用本地命令' },
          ],
        }}
      >
        <button
          type="button"
          title="切换会话模型"
          className={`plain ${styles.status}`}
          data-unavailable={(!!modelName && !modelReady) || undefined}
        >
          {modelReady ? modelName : modelName ? '模型不可用，请重新选择' : '本地命令模式'}
          <DownOutlined aria-hidden />
        </button>
      </Dropdown>
      <Button
        type="text"
        icon={<SettingOutlined />}
        title="打开模型设置"
        aria-label="打开模型设置"
        onClick={onModels}
      />
    </div>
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
  )
}
