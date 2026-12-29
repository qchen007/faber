import { App, Button, Dropdown, Input } from 'antd'
import { DeleteOutlined, EditOutlined, FolderOpenOutlined, InboxOutlined, MoreOutlined, PushpinOutlined } from '@ant-design/icons'
import type { Chat } from '@faber/sdk'
import type { DesktopRuntime } from '../../state/use-runtime'

export function useNameDialog() {
  const { modal, message } = App.useApp()
  return (label: string, initial: string, save: (name: string) => Promise<unknown>) => {
    let value = initial
    modal.confirm({
      title: label, icon: null, okText: '保存', cancelText: '取消', focusable: { autoFocusButton: null },
      content: <Input autoFocus aria-label={label} placeholder="输入名称" maxLength={100} defaultValue={initial}
        onChange={event => { value = event.target.value }} />,
      async onOk() {
        if (!value.trim()) { void message.warning('请输入名称'); throw new Error('empty') }
        if (!await save(value.trim())) throw new Error('save failed')
      },
    })
  }
}

export function ChatMenu({ chat, runtime, onRemoved }: {
  chat: Chat; runtime: DesktopRuntime; onRemoved(id: string): void
}) {
  const { modal } = App.useApp()
  const nameDialog = useNameDialog()
  const { sync, workspace } = runtime
  const id = chat.id
  function update(patch: Partial<Pick<Chat, 'projectId' | 'title' | 'archived' | 'pinned'>>) {
    return sync({ type: 'updateChat', id, ...patch })
  }

  return <Dropdown trigger={['click']} placement="bottomLeft" menu={{
    items: [
      { key: 'title', label: '重命名', icon: <EditOutlined /> },
      { key: 'pin', label: chat.pinned ? '取消置顶' : '置顶', icon: <PushpinOutlined /> },
      { key: 'move', label: '移动到项目', icon: <FolderOpenOutlined />, disabled: !workspace.projects.length,
        children: [
          { key: 'none', label: '移出项目', disabled: chat.projectId === null },
          ...workspace.projects.map(p => ({ key: p.id, label: p.name, disabled: p.id === chat.projectId })),
        ] },
      { key: 'archive', label: chat.archived ? '取消归档' : '归档', icon: <InboxOutlined /> },
      { type: 'divider' },
      { key: 'delete', label: '删除聊天', danger: true, icon: <DeleteOutlined /> },
    ],
    onClick: ({ key }) => {
      if (key === 'title') nameDialog('重命名聊天', chat.title, title => update({ title }))
      else if (key === 'pin') void update({ pinned: !chat.pinned })
      else if (key === 'archive') void update({ archived: !chat.archived }).then(saved => {
        if (saved && !chat.archived) onRemoved(id)
      })
      else if (key === 'delete') modal.confirm({
        title: '删除这段聊天？', content: '全部消息、运行历史和关联草稿的所有版本将永久删除。',
        okText: '删除', okButtonProps: { danger: true }, cancelText: '取消',
        async onOk() { if (await sync({ type: 'deleteChat', id })) onRemoved(id) },
      })
      else void update({ projectId: key === 'none' ? null : key })
    },
  }}>
    <Button className="more" type="text" size="small" aria-label={'管理聊天 ' + chat.title} icon={<MoreOutlined />} />
  </Dropdown>
}
