import {
  BranchesOutlined,
  DesktopOutlined,
  DownOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  SafetyOutlined,
} from '@ant-design/icons'
import type { CodingOptions, Project, Repository } from '@faber/sdk'
import { App, Button, Dropdown } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { useNameDialog } from '../features/projects/ChatMenu'
import { client, explain } from '../state/client'
import styles from './ChatContext.module.css'

export type Intent = 'chat' | CodingOptions['intent']
const intents = {
  auto: '自动 · 按需使用工具',
  chat: '普通聊天',
  analyze: '分析 · 只读',
  edit: '修改 · 生成候选',
  review: '审查 · 只读',
}

export function useBinding(projectId?: string) {
  const [snapshot, setSnapshot] = useState<{ version: number; binding?: Repository }>()
  const [version, reload] = useState(0)
  useEffect(() => {
    let live = true
    setSnapshot(undefined)
    if (projectId)
      void client
        .binding(projectId)
        .then((binding) => {
          if (live) setSnapshot({ version, binding })
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [projectId, version])
  return {
    binding:
      snapshot?.version === version && snapshot.binding?.projectId === projectId
        ? snapshot.binding
        : undefined,
    refresh: useCallback(() => reload((r) => r + 1), []),
  }
}
export function Permission({
  intent,
  onChange,
  available,
  disabled,
}: {
  intent: Intent
  onChange: (v: Intent) => void
  available: boolean
  disabled: boolean
}) {
  return (
    <Dropdown
      trigger={['click']}
      disabled={disabled}
      menu={{
        selectable: true,
        selectedKeys: [intent],
        onClick: ({ key }) => onChange(key as Intent),
        items: (Object.keys(intents) as Intent[]).map((key) => ({
          key,
          label: key === 'chat' ? '普通聊天 · 不自动读取项目' : intents[key],
          disabled: key !== 'chat' && !available,
          title: available ? undefined : '编程需要支持工具的模型',
        })),
      }}
    >
      <Button size="small" type="text" aria-label="选择执行权限" icon={<SafetyOutlined />}>
        {intent === 'auto' ? '自动' : intents[intent]}
        <DownOutlined />
      </Button>
    </Dropdown>
  )
}
interface Props {
  project?: Project
  existing?: boolean
  projects: Project[]
  disabled: boolean
  binding?: Repository
  save: (p: Project) => Promise<boolean>
  refresh: () => Promise<unknown>
  onSelect: (id?: string) => void
  onBound: () => void
}
export function ChatContext({
  project,
  existing,
  projects,
  disabled,
  binding,
  save,
  refresh,
  onSelect,
  onBound,
}: Props) {
  const dialog = useNameDialog()
  const { message } = App.useApp()
  const [busy, setBusy] = useState(false)
  async function folder(id: string) {
    setBusy(true)
    try {
      const board = await client.pickWorkspace(id)
      if (board?.binding) {
        await refresh()
        onSelect(id)
        onBound()
      }
    } catch (e) {
      void message.error(explain(e))
    } finally {
      setBusy(false)
    }
  }
  function create() {
    dialog('新建项目', '', async (name) => {
      const id = crypto.randomUUID()
      if (!(await save({ id, name }))) return false
      onSelect(id)
      return true
    })
  }
  return (
    <div className={styles.context} data-existing={existing || undefined}>
      <span className={styles.local}>
        <DesktopOutlined />
        本机
      </span>
      <Dropdown
        trigger={['click']}
        disabled={busy || disabled}
        menu={{
          selectable: true,
          selectedKeys: [project?.id ?? 'none'],
          style: { maxHeight: '55vh', overflowY: 'auto', maxWidth: 350 },
          items: [
            { key: 'none', label: '不在项目中' },
            ...projects.map((p) => ({ key: p.id, label: p.name, icon: <FolderOpenOutlined /> })),
            { type: 'divider' },
            { key: 'add', icon: <PlusOutlined />, label: '新建项目…' },
            { key: 'pick', icon: <FolderOpenOutlined />, label: '打开文件夹为新项目…' },
          ],
          onClick: ({ key }) => {
            if (key === 'add') create()
            else if (key === 'pick') void folder(crypto.randomUUID())
            else onSelect(key === 'none' ? undefined : key)
          },
        }}
      >
        <button
          className={`plain ${styles.select}`}
          aria-label={existing ? '更改会话项目' : '选择会话项目'}
          title={project?.name ?? '不在项目中'}
          type="button"
        >
          <FolderOpenOutlined />
          <b>{project?.name ?? '不在项目中'}</b>
          <DownOutlined />
        </button>
      </Dropdown>
      {project && <Directory project={project} binding={binding} disabled={disabled} onBound={onBound} />}
    </div>
  )
}

export function Directory({
  project,
  binding,
  disabled,
  onBound,
}: Pick<Props, 'binding' | 'disabled' | 'onBound'> & { project: Project }) {
  const { message, modal } = App.useApp()
  const [busy, setBusy] = useState(false)
  async function update(remove = false) {
    setBusy(true)
    try {
      if (remove && binding) await client.unbindWorkspace(binding.bindingId, binding.generation)
      else if (!(await client.pickWorkspace(project.id))) return
      onBound()
    } catch (error) {
      void message.error(explain(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.directory}>
      {!binding?.authorized && (
        <Button disabled={disabled} loading={busy} size="small" type="text" onClick={() => void update()}>
          {binding ? '重新授权目录' : '绑定目录'}
        </Button>
      )}
      {binding && (
        <Dropdown
          trigger={['click']}
          disabled={disabled || busy}
          menu={{
            items: [
              { key: 'root', label: binding.root ?? binding.name, disabled: true },
              {
                key: 'change',
                label: '更换目录',
                onClick: () =>
                  modal.confirm({
                    title: '更换项目目录？',
                    content: '更换后原目录的编程任务将无法继续或写回。',
                    okText: '选择目录',
                    cancelText: '取消',
                    onOk: () => update(),
                  }),
              },
              {
                key: 'remove',
                label: '解除绑定',
                danger: true,
                onClick: () =>
                  modal.confirm({
                    title: '解除目录绑定？',
                    content: '历史记录会保留，旧任务将无法继续或写回。',
                    okText: '解除绑定',
                    cancelText: '取消',
                    onOk: () => update(true),
                  }),
              },
            ],
            style: { maxWidth: '70vw', overflowWrap: 'anywhere' },
          }}
        >
          <Button
            type="text"
            size="small"
            aria-label="项目目录选项"
            className={styles.branch}
            title={binding.root ?? binding.name}
            loading={busy}
          >
            {binding.branch !== '非 Git 目录' && <BranchesOutlined />}
            <span>{binding.branch === '非 Git 目录' ? '项目目录' : binding.branch}</span>
            <DownOutlined />
          </Button>
        </Dropdown>
      )}
    </div>
  )
}
