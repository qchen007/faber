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
const intents = { chat: '默认权限', analyze: '分析 · 只读', edit: '修改 · 生成候选', review: '审查 · 只读' }

export function useBinding(projectId?: string) {
  const [snapshot, setSnapshot] = useState<{ version: number; binding?: Repository }>()
  const [version, reload] = useState(0)
  useEffect(() => {
    let live = true
    setSnapshot(undefined)
    if (projectId)
      void client
        .listTasks(projectId)
        .then((result) => {
          if (live) setSnapshot({ version, binding: result.binding })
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
        {intents[intent]}
        <DownOutlined />
      </Button>
    </Dropdown>
  )
}
interface Props {
  project?: Project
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
    <div className={styles.context}>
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
          aria-label="选择会话项目"
          title={project?.name ?? '不在项目中'}
          type="button"
        >
          <FolderOpenOutlined />
          <b>{project?.name ?? '不在项目中'}</b>
          <DownOutlined />
        </button>
      </Dropdown>
      {project &&
        (binding?.authorized ? (
          <span className={styles.branch} title={binding.root}>
            {binding.branch !== '非 Git 目录' && <BranchesOutlined />}
            <span>{binding.branch === '非 Git 目录' ? '已绑定目录' : binding.branch}</span>
          </span>
        ) : (
          <Button
            disabled={disabled}
            loading={busy}
            size="small"
            type="text"
            onClick={() => void folder(project.id)}
          >
            {binding ? '重新授权目录' : '绑定目录'}
          </Button>
        ))}
    </div>
  )
}
