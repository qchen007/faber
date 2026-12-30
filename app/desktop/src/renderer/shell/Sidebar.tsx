import {
  AppstoreOutlined,
  ClockCircleOutlined,
  EditOutlined,
  MenuFoldOutlined,
  SearchOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import { Activity, type ReactNode } from 'react'
import { Mark } from '../shared/Brand'

import styles from './Sidebar.module.css'

export type Route = { page: 'project'; projectId: string } | { page: 'chat' | 'extensions' | 'schedules' }

interface Props {
  page: Route['page']
  ready: boolean
  persistent: boolean
  hidden: boolean
  settingsMenu?: ReactNode
  children: ReactNode
  onNavigate(route: Route): void
  onSettings(): void
  onNewChat(): void
  onSearch(): void
  onCollapse(): void
}

export function Sidebar({
  page,
  ready,
  persistent,
  hidden,
  settingsMenu,
  children,
  onNavigate,
  onSettings,
  onNewChat,
  onSearch,
  onCollapse,
}: Props) {
  return (
    <aside className={styles.sidebar} hidden={hidden}>
      {settingsMenu}
      <Activity mode={settingsMenu ? 'hidden' : 'visible'}>
        <div className={styles.brand}>
          <Mark />
          Faber
          <Tooltip title="收起侧栏">
            <Button aria-label="收起侧栏" type="text" icon={<MenuFoldOutlined />} onClick={onCollapse} />
          </Tooltip>
        </div>
        <nav className={styles.primary} aria-label="主导航">
          <button
            type="button"
            aria-label="新聊天"
            className={`plain ${styles.create}`}
            disabled={!ready}
            onClick={onNewChat}
          >
            <EditOutlined />
            新聊天
          </button>
          <button type="button" className="plain" aria-label="搜索聊天" onClick={onSearch}>
            <SearchOutlined />
            搜索聊天<kbd>Ctrl K</kbd>
          </button>
          <button
            type="button"
            className="plain"
            aria-label="定时任务"
            aria-current={page === 'schedules' ? 'page' : undefined}
            onClick={() => onNavigate({ page: 'schedules' })}
          >
            <ClockCircleOutlined />
            定时任务
          </button>
          <button
            type="button"
            className="plain"
            aria-label="插件与技能"
            aria-current={page === 'extensions' ? 'page' : undefined}
            onClick={() => onNavigate({ page: 'extensions' })}
          >
            <AppstoreOutlined />
            插件与技能
          </button>
        </nav>
        {children}
        <div className={styles.foot}>
          <button type="button" className="plain" aria-label="设置" onClick={onSettings}>
            <SettingOutlined />
            设置
          </button>
          <small>{persistent ? '对话保存在本机' : '临时会话 · 退出后清空'}</small>
        </div>
      </Activity>
    </aside>
  )
}
