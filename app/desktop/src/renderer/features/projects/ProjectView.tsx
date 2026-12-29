import { FolderOpenOutlined, MessageOutlined, MoreOutlined, PlusOutlined } from '@ant-design/icons'
import type { Chat, DraftSummary, Project } from '@faber/sdk'
import { App, Button, Dropdown } from 'antd'
import { DraftList } from '../../shared/artifacts/DraftList'
import styles from '../../shared/Page.module.css'
import { useNameDialog } from './ChatMenu'
import { type ChatActions, ChatRow } from './ChatRow'

interface Props {
  actions: ChatActions
  project: Project
  chats: Chat[]
  files: DraftSummary[]
  onCreateChat(projectId: string, id: string): Promise<boolean>
  onSave(project: Project): Promise<boolean>
  onRemove(id: string): Promise<boolean>
  onOpenDraft(id: string): void
}

export function ProjectView({
  project,
  chats,
  files,
  actions,
  onCreateChat,
  onSave,
  onRemove,
  onOpenDraft,
}: Props) {
  const { modal } = App.useApp()
  const nameDialog = useNameDialog()
  async function createChat() {
    const id = crypto.randomUUID()
    if (await onCreateChat(project.id, id)) actions.onOpen(id)
  }
  return (
    <section className={styles.page}>
      <div className={styles.title}>
        <FolderOpenOutlined />
        <h1>{project.name}</h1>
        <Button icon={<PlusOutlined />} type="primary" onClick={createChat}>
          在项目中新建聊天
        </Button>
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              {
                key: 'rename',
                label: '重命名项目',
                onClick: () => nameDialog('重命名项目', project.name, (name) => onSave({ ...project, name })),
              },
              {
                key: 'delete',
                label: '删除项目',
                danger: true,
                onClick: () =>
                  modal.confirm({
                    title: '删除项目？',
                    content: '只移除项目分组，保留聊天、定时任务和草稿。',
                    okText: '删除',
                    okButtonProps: { danger: true },
                    cancelText: '取消',
                    async onOk() {
                      if (!(await onRemove(project.id))) throw new Error('remove failed')
                    },
                  }),
              },
            ],
          }}
        >
          <Button type="text" aria-label="项目选项" icon={<MoreOutlined />} />
        </Dropdown>
      </div>
      <h2>
        聊天 <small>{chats.length}</small>
      </h2>
      {chats.map((chat) => (
        <ChatRow
          key={chat.id}
          chat={chat}
          actions={actions}
          icon={<MessageOutlined />}
          meta={new Date(chat.updatedAt).toLocaleDateString()}
        />
      ))}
      {!chats.length && <p className={styles.empty}>在这里开始聊天，或从侧栏将已有聊天移入项目。</p>}
      <h2>
        项目文件 <small>{files.length}</small>
      </h2>
      <DraftList drafts={files} onOpenDraft={onOpenDraft} />
      {!files.length && <p className={styles.empty}>项目内聊天和定时任务生成的草稿会显示在这里。</p>}
    </section>
  )
}
