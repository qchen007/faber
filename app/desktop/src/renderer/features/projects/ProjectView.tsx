import { App, Button, Dropdown } from 'antd'
import { FolderOpenOutlined, MoreOutlined, PlusOutlined, MessageOutlined } from '@ant-design/icons'
import type { Project } from '@faber/sdk'
import type { DesktopRuntime } from '../../state/use-runtime'
import { DraftList } from '../../shared/artifacts/DraftList'
import { ChatMenu, useNameDialog } from './ChatMenu'

interface Props {
  runtime: DesktopRuntime
  project: Project
  openChat(id?: string): void
  openDraft(id: string): void
}

export function ProjectView({ runtime, project, openChat, openDraft }: Props) {
  const { chats, schedules, drafts } = runtime.workspace
  const { modal } = App.useApp()
  const nameDialog = useNameDialog()
  const members = chats.filter(c => c.projectId === project.id)
  const ids = new Set(members.map(c => c.id))
  const files = drafts.filter(d => ids.has(d.sessionId))
  const visible = members.filter(c => !c.archived && !schedules.some(s => s.id === c.id))
  async function createChat() {
    const id = crypto.randomUUID()
    if (await runtime.sync({ type: 'createChat', projectId: project.id, id })) openChat(id)
  }
  return <section className="feature-page">
    <div className="page-title">
      <FolderOpenOutlined /><h1>{project.name}</h1>
      <Button icon={<PlusOutlined />} type="primary" onClick={createChat}>在项目中新建聊天</Button>
      <Dropdown trigger={['click']} menu={{ items: [
        { key: 'rename', label: '重命名项目', onClick: () => nameDialog('重命名项目', project.name,
          name => runtime.sync({ type: 'saveProject', project: { ...project, name } })) },
        { key: 'delete', label: '删除项目', danger: true, onClick: () => modal.confirm({
          title: '删除项目？', content: '只移除项目分组，保留聊天、定时任务和草稿。',
          okText: '删除', okButtonProps: { danger: true }, cancelText: '取消',
          async onOk() { if (await runtime.sync({ type: 'removeProject', id: project.id })) openChat() },
        }) },
      ] }}><Button type="text" aria-label="项目选项" icon={<MoreOutlined />} /></Dropdown>
    </div>
    <h2>聊天 <small>{visible.length}</small></h2>
    {visible.map(c => <div className="chat-row" key={c.id}>
      <button className="row-label" onClick={() => openChat(c.id)}>
        <MessageOutlined /><span>{c.title}</span><small>{new Date(c.updatedAt).toLocaleDateString()}</small>
      </button>
      <ChatMenu chat={c} runtime={runtime} onRemoved={() => {}} />
    </div>)}
    {!visible.length && <p className="empty-note">在这里开始聊天，或从侧栏将已有聊天移入项目。</p>}
    <h2>项目文件 <small>{files.length}</small></h2>
    <DraftList drafts={files} open={openDraft} />
    {!files.length && <p className="empty-note">项目内聊天和定时任务生成的草稿会显示在这里。</p>}
  </section>
}
