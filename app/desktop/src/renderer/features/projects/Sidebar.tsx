import { useEffect, useState } from 'react'
import { Button, Tooltip } from 'antd'
import {
  AppstoreOutlined, ClockCircleOutlined, EditOutlined, FolderOpenOutlined, FolderOutlined,
  MenuFoldOutlined, PlusOutlined, PushpinFilled, RightOutlined, SearchOutlined, SettingOutlined,
} from '@ant-design/icons'
import type { Chat } from '@faber/sdk'
import type { DesktopRuntime } from '../../state/use-runtime'
import { Mark } from '../../shared/Brand'
import { ChatMenu, useNameDialog } from './ChatMenu'
import { Search } from './Search'

export type Page = 'chat' | 'extensions' | 'project' | 'settings' | 'schedules'

interface Props {
  runtime: DesktopRuntime
  page: Page
  projectId?: string
  navigate(page: Page): void
  openProject(id: string): void
  openChat(id?: string): void
  collapse(): void
  hidden: boolean
}

export function Sidebar({ runtime, page, projectId, navigate, openProject, openChat, collapse, hidden }: Props) {
  const { workspace: { chats, projects, schedules }, active, persistent, ready } = runtime
  const [search, setSearch] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const nameDialog = useNameDialog()
  const available = chats.filter(c => !c.archived && !schedules.some(s => s.id === c.id))
  const recent = available.filter(c => !c.projectId)
  useEffect(() => {
    if (projectId) setExpanded(prev => new Set(prev).add(projectId))
  }, [projectId])
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearch(true)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])

  function onRemoved(id: string) { if (id === active && page === 'chat') openChat() }
  function row(c: Chat) {
    return <div className={'chat-row' + (page === 'chat' && c.id === active ? ' selected' : '')} key={c.id}>
      <button className="row-label" title={c.title} onClick={() => openChat(c.id)}>
        {c.pinned && <PushpinFilled />}<span>{c.title}</span>
      </button>
      <ChatMenu chat={c} runtime={runtime} onRemoved={onRemoved} />
    </div>
  }

  function createProject() {
    nameDialog('新建项目', '', async name => {
      const id = crypto.randomUUID()
      const result = await runtime.sync({ type: 'saveProject', project: { id, name } })
      if (result) openProject(id)
      return result
    })
  }

  return <>
    {!hidden && <aside className="sidebar">
      <div className="brand"><Mark />Faber
        <Tooltip title="收起侧栏"><Button aria-label="收起侧栏" type="text" icon={<MenuFoldOutlined />} onClick={collapse} /></Tooltip>
      </div>
      <nav className="primary" aria-label="主导航">
        <button aria-label="新聊天" className="new-chat" disabled={!ready} onClick={() => openChat()}><EditOutlined />新聊天</button>
        <button aria-label="搜索聊天" onClick={() => setSearch(true)}><SearchOutlined />搜索聊天<kbd>Ctrl K</kbd></button>
        <button aria-label="定时任务" className={page === 'schedules' ? 'selected' : ''} onClick={() => navigate('schedules')}><ClockCircleOutlined />定时任务</button>
        <button aria-label="插件与技能" className={page === 'extensions' ? 'selected' : ''} onClick={() => navigate('extensions')}><AppstoreOutlined />插件与技能</button>
      </nav>
      <div className="sidebar-scroll">
        <h2>项目<Tooltip title="新建项目"><Button type="text" aria-label="新建项目" disabled={!ready}
          icon={<PlusOutlined />} size="small" onClick={createProject} /></Tooltip></h2>
        {!projects.length && <button className="empty-link" disabled={!ready} onClick={createProject}><FolderOutlined />创建第一个项目</button>}
        {projects.map(p => {
          const open = expanded.has(p.id)
          return <div key={p.id}>
            <div className={'folder' + (page === 'project' && p.id === projectId ? ' selected' : '')}>
              <button className="chevron" aria-label={(open ? '收起' : '展开') + p.name} aria-expanded={open}
                onClick={() => setExpanded(prev => {
                  const next = new Set(prev)
                  if (open) next.delete(p.id)
                  else next.add(p.id)
                  return next
                })}><RightOutlined rotate={open ? 90 : 0} /></button>
              <button className="row-label" aria-label={p.name} onClick={() => openProject(p.id)}>
                {open ? <FolderOpenOutlined /> : <FolderOutlined />}<span>{p.name}</span>
              </button>
            </div>
            {open && <div className="nested">{available.filter(c => c.projectId === p.id).map(row)}</div>}
          </div>
        })}
        <h2>最近聊天</h2>
        {recent.length ? recent.map(row) : <div className="sidebar-hint">暂无聊天记录</div>}
      </div>
      <div className="sidebar-foot">
        <button aria-label="设置" className={page === 'settings' ? 'selected' : ''} onClick={() => navigate('settings')}><SettingOutlined />设置</button>
        <small>{persistent ? '对话保存在本机' : '临时会话 · 退出后清空'}</small>
      </div>
    </aside>}
    {search && <Search runtime={runtime} openChat={openChat} onRemoved={onRemoved} close={() => setSearch(false)} />}
  </>
}
