import { useRef, useState } from 'react'
import { Button, Tooltip, type InputRef } from 'antd'
import {
  AppstoreOutlined, FileTextOutlined, ProfileOutlined, SettingOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined, MessageOutlined, PlusOutlined,
} from '@ant-design/icons'
import { useRuntime } from './state/use-runtime'
import { Messages } from './features/tasks/messages/Messages'
import { Composer } from './features/tasks/composer/Composer'
import { ArtifactList } from './features/artifacts/preview/ArtifactList'
import { RevisionDialog } from './features/artifacts/revisions/RevisionDialog'
import { Extensions } from './features/extensions/Extensions'
import { Settings } from './features/settings/data/Settings'

const pages = [
  { name: '任务', icon: <ProfileOutlined /> },
  { name: '成果', icon: <FileTextOutlined /> },
  { name: '扩展', icon: <AppstoreOutlined /> },
  { name: '设置', icon: <SettingOutlined /> },
] as const

function Mark() {
  return <svg viewBox="0 0 40 40" aria-hidden="true">
    <path fill="#5b53d8" d="M4 12 12 4H38L30 12ZM4 24 12 16H30L22 24Z" />
    <path fill="#9992ff" d="M4 36 12 28H20L12 36Z" />
  </svg>
}

export function App() {
  const {
    threads, active, thread, commands, ready, offline, persistent, busy, error,
    startThread, selectThread, send: submit, retry, cancel,
  } = useRuntime()
  const [input, setInput] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const editor = useRef<InputRef>(null)
  const empty = !thread.turns.length
  const [page, setPage] = useState<typeof pages[number]['name']>('任务')
  const [artifact, setArtifact] = useState<string>()
  const [enterToSend, setEnterToSend] = useState(true)

  function select(id?: string) {
    setPage('任务')
    if (id) selectThread(id)
    else startThread()
    setInput('')
    editor.current?.focus()
  }

  return <div className="shell">
    {!collapsed && <aside>
      <div className="brand"><Mark /> Faber</div>
      <Button size="large" icon={<PlusOutlined />} disabled={!ready} onClick={() => select()}>新建对话</Button>
      <div className="pages">
        {pages.map(item => <Button type="text" key={item.name} aria-label={item.name} icon={item.icon}
          aria-current={page === item.name ? 'page' : undefined} onClick={() => setPage(item.name)}>
          {item.name}
        </Button>)}
      </div>
      <h2>最近对话</h2>
      <nav>
        {threads.map(item => <Button key={item.id} type="text" className={page === '任务' && item.id === active ? 'selected' : ''}
          icon={<MessageOutlined />} onClick={() => select(item.id)}>
          {item.turns[0]?.task.input ?? '新对话'}
        </Button>)}
      </nav>
      <small>{persistent ? '对话保存在本机' : '对话仅保留在本次运行中'}</small>
    </aside>}
    <main>
      <header>
        <Tooltip title={collapsed ? '展开侧栏' : '收起侧栏'}>
          <Button type="text" aria-label="切换侧栏" onClick={() => setCollapsed(!collapsed)}
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} />
        </Tooltip>
        <span className={offline ? 'error' : 'status'}>
          {offline ? '本地运行时不可用' : commands.length ? '本地命令模式' : '正在连接…'}
        </span>
      </header>
      {page === '成果' && <ArtifactList entries={threads.flatMap(item => item.turns)} open={setArtifact} />}
      {page === '扩展' && <Extensions commands={commands} choose={name => {
        setInput(name + ' ')
        setPage('任务')
      }} />}
      {page === '设置' && <Settings persistent={persistent} enterToSend={enterToSend} onChange={setEnterToSend} />}
      {artifact && <RevisionDialog artifactId={artifact} close={() => setArtifact(undefined)} />}
      {page === '任务' && <>
        {empty ? <div className="intro">
          <Mark />
          <h1>今天想创建什么？</h1>
          <p>从技能或插件草稿开始，或输入 / 浏览本地命令。</p>
        </div> : <Messages turns={thread.turns} busy={busy} onRetry={retry} onCancel={cancel} onOpen={setArtifact} />}
        <Composer {...{ commands, editor, input, setInput, submit, empty, error, busy, ready, enterToSend }} />
      </>}
    </main>
  </div>
}
