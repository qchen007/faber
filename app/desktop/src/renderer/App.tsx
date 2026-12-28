import { useRef, useState } from 'react'
import { Button, Input, Tooltip, type InputRef } from 'antd'
import {
  ApiOutlined, ArrowUpOutlined, BulbOutlined, CodeOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined, MessageOutlined, PlusOutlined,
} from '@ant-design/icons'
import { useRuntime } from './state/use-runtime'
import { Messages } from './features/chat/messages/Messages'
import { suggest } from './features/chat/composer/commands/suggest'
import { expectsName } from './features/chat/composer/commands/arguments'

const shortcuts = [
  { name: '/skill create', title: '创建技能', icon: <BulbOutlined /> },
  { name: '/plugin create', title: '创建插件', icon: <ApiOutlined /> },
  { name: '/help', title: '查看命令', icon: <CodeOutlined /> },
]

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
  const candidates = suggest(input, commands)

  function select(id?: string) {
    if (id) selectThread(id)
    else startThread()
    setInput('')
    editor.current?.focus()
  }

  async function send(value: string) {
    const prompt = value.trim()
    if (!prompt || busy) return
    setInput('')
    await submit(prompt)
    editor.current?.focus()
  }

  function choose(name: string) {
    if (!expectsName(name)) return void send(name)
    setInput(name + ' ')
    editor.current?.focus({ cursor: 'end' })
  }

  return <div className="shell">
    {!collapsed && <aside>
      <div className="brand"><Mark /> Faber</div>
      <Button size="large" icon={<PlusOutlined />} disabled={!ready} onClick={() => select()}>新建对话</Button>
      <h2>最近对话</h2>
      <nav>
        {threads.map(item => <Button key={item.id} type="text" className={item.id === active ? 'selected' : ''}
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
      {empty ? <div className="intro">
        <Mark />
        <h1>今天想创建什么？</h1>
        <p>从技能或插件草稿开始，或输入 / 浏览本地命令。</p>
      </div> : <Messages turns={thread.turns} busy={busy} onRetry={retry} onCancel={cancel} />}
      <section className={empty ? 'compose welcome' : 'compose'}>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="box">
          {!!candidates.length && <div className="suggestions">
            {candidates.map(item => <Button key={item.name} type="text" onClick={() => choose(item.name)}>
              <b>{item.name}</b> {item.description}
            </Button>)}
          </div>}
          <Input.TextArea ref={editor} autoFocus variant="borderless" aria-label="命令输入框"
            autoSize={{ minRows: 2, maxRows: 5 }} maxLength={4000}
            value={input} onChange={event => setInput(event.target.value)}
            placeholder="输入命令，例如 /skill create 周报助手"
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void send(input)
              }
            }} />
          <footer>
            <Button type="text" size="small" icon={<CodeOutlined />} onClick={() => {
              setInput('/')
              editor.current?.focus()
            }}>命令</Button>
            <Button aria-label="发送" type="primary" shape="circle" icon={<ArrowUpOutlined />}
              loading={ready && busy} disabled={!input.trim() || busy} onClick={() => void send(input)} />
          </footer>
        </div>
        {empty && <div className="shortcuts">
          {shortcuts.filter(item => commands.some(command => command.name === item.name)).map(item =>
            <Button key={item.name} shape="round" icon={item.icon} onClick={() => choose(item.name)}>
              {item.title}
            </Button>)}
        </div>}
      </section>
    </main>
  </div>
}
