import { useRef, useState } from 'react'
import { Button, Spin, type InputRef } from 'antd'
import { ArrowLeftOutlined, MenuUnfoldOutlined, RightOutlined } from '@ant-design/icons'
import { useRuntime } from './state/use-runtime'
import { Composer } from './features/chat/composer/Composer'
import { Messages } from './features/chat/messages/Messages'
import { Sidebar, type Page } from './features/projects/Sidebar'
import { ProjectView } from './features/projects/ProjectView'
import { Schedules } from './features/schedules/Schedules'
import { Extensions } from './features/extensions/Extensions'
import { Settings } from './features/settings/Settings'
import { RevisionDialog } from './shared/artifacts/RevisionDialog'
import { Mark } from './shared/Brand'

export function App() {
  const runtime = useRuntime()
  const { active, workspace, commands, ready, offline, persistent, turns, loading, busy, pending } = runtime
  const [page, navigate] = useState<Page>('chat')
  const [projectId, setProjectId] = useState<string>()
  const [collapsed, setCollapsed] = useState(false)
  const [artifact, setArtifact] = useState<string>()
  const [enterToSend, setEnterToSend] = useState(true)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const editor = useRef<InputRef>(null)
  const chat = workspace.chats.find(c => c.id === active)
  const schedule = workspace.schedules.find(s => s.id === active)
  const project = workspace.projects.find(p => p.id === (page === 'project' ? projectId : chat?.projectId))
  const input = inputs[active] ?? ''
  const empty = !turns.length

  function openChat(id?: string) {
    runtime.select(id)
    navigate('chat')
  }

  function openProject(id: string) {
    setProjectId(id)
    navigate('project')
  }

  function setInput(value: string) {
    setInputs(prev => ({ ...prev, [active]: value }))
  }

  function clearSent(id: string, sent?: string) {
    setInputs(prev => prev[id]?.trim() === sent ? { ...prev, [id]: '' } : prev)
  }

  async function submit(input: string) {
    if (await runtime.send(input)) clearSent(active, input)
  }

  async function reconcile() {
    const request = runtime.uncertain
    if (request && await runtime.reconcile() && request.input) clearSent(request.id, request.input)
  }

  function choose(command: string) {
    const id = crypto.randomUUID()
    setInputs(prev => ({ ...prev, [id]: command + ' ' }))
    openChat(id)
  }

  return <div className="shell">
    <Sidebar {...{ runtime, page, navigate, openProject, openChat }} projectId={project?.id}
      hidden={collapsed} collapse={() => setCollapsed(true)} />
    <main>
      <header>
        {collapsed && <Button type="text" aria-label="展开侧栏" icon={<MenuUnfoldOutlined />} onClick={() => setCollapsed(false)} />}
        {page === 'chat' && (schedule
          ? <Button type="text" size="small" icon={<ArrowLeftOutlined />} onClick={() => navigate('schedules')}>定时任务</Button>
          : project && <button className="breadcrumb" onClick={() => openProject(project.id)}>{project.name}<RightOutlined /></button>)}
        {page === 'chat' && <strong>{chat?.title ?? '新聊天'}</strong>}
        {offline
          ? <Button onClick={runtime.reconnect} danger size="small">连接失败，重新连接</Button>
          : <span className="status">{ready ? '本地命令模式' : '正在连接…'}</span>}
      </header>
      {runtime.uncertain && <div role="alert" className="notice">请求响应超时，执行结果待确认。
        <Button size="small" disabled={pending} onClick={reconcile}>核对原请求</Button>
      </div>}
      {page === 'project' && project && <ProjectView runtime={runtime} project={project} openChat={openChat} openDraft={setArtifact} />}
      {page === 'schedules' && <Schedules runtime={runtime} openChat={openChat} />}
      {page === 'extensions' && <Extensions commands={commands} drafts={workspace.drafts} open={setArtifact} choose={choose} />}
      {page === 'settings' && <Settings persistent={persistent} enterToSend={enterToSend} onChange={setEnterToSend} />}
      {page === 'chat' && (loading ? <Spin className="loading" /> : <>
        {empty ? <div className="intro">
          <Mark />
          <h1>{schedule ? '暂无运行记录' : '今天想做什么？'}</h1>
          <p>{schedule ? '任务执行后，记录会显示在这里。' : '创建技能、起草插件，或输入 / 浏览本地命令。'}</p>
        </div> : <Messages turns={turns} busy={busy} onRetry={runtime.retry} onCancel={runtime.cancel} onOpen={setArtifact} />}
        {!schedule && <Composer key={active} {...{ commands, editor, input, setInput, empty, busy, ready, enterToSend }}
          submit={submit} />}
      </>)}
      {artifact && <RevisionDialog artifactId={artifact} saved={() => void runtime.sync()} close={() => setArtifact(undefined)} />}
    </main>
  </div>
}
