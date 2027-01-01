import {
  AppstoreOutlined,
  ClockCircleOutlined,
  EditOutlined,
  EllipsisOutlined,
  MenuFoldOutlined,
  SearchOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import { Activity, type ReactNode, useState } from 'react'
import { Mark } from '../shared/Brand'

import styles from './Sidebar.module.css'

export type Route =
  | { page: 'workbench'; projectId?: string }
  | { page: 'project'; projectId: string }
  | { page: 'chat' | 'extensions' | 'schedules' }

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
  const [more, setMore] = useState(false)
  return (
    <aside className={styles.sidebar} hidden={hidden}>
      {settingsMenu}
      <Activity mode={settingsMenu ? 'hidden' : 'visible'}>
        <div className={styles.brand}>
          <Mark />
          Faber
          <Button
            type="text"
            title="搜索聊天 · Ctrl K"
            aria-label="搜索聊天"
            icon={<SearchOutlined />}
            onClick={onSearch}
          />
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
            新聊天<kbd>Ctrl N</kbd>
          </button>
          <button
            type="button"
            className="plain"
            aria-label="定时任务"
            aria-current={page === 'schedules' ? 'page' : undefined}
            onClick={() => onNavigate({ page: 'schedules' })}
          >
            <ClockCircleOutlined />
            自动化
          </button>
          <button
            type="button"
            className="plain"
            aria-label="插件与技能"
            aria-current={page === 'extensions' ? 'page' : undefined}
            onClick={() => onNavigate({ page: 'extensions' })}
          >
            <AppstoreOutlined />
            插件
          </button>
          <button type="button" className="plain" aria-expanded={more} onClick={() => setMore(!more)}>
            <EllipsisOutlined />
            更多
          </button>
          {more && (
            <div className={styles.more}>
              <button type="button" disabled className="plain">
                资料空间 · 待开放
              </button>
              <button type="button" disabled className="plain">
                代码审查 · 待开放
              </button>
            </div>
          )}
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
