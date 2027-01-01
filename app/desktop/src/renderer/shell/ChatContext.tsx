import {
  BranchesOutlined,
  DesktopOutlined,
  DownOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  SafetyOutlined,
} from '@ant-design/icons'
import type { ChatPreferences, Project, Repository } from '@faber/sdk'
import { App, Button, Dropdown } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { client, explain } from '../state/client'
import styles from './ChatContext.module.css'

type Access = NonNullable<ChatPreferences['permission']>
const permissions = {
  read: { label: '仅可查看', title: '按需读取项目文件和附件，不修改文件或运行检查' },
  project: { label: '项目内修改', title: '可在项目内生成变更，运行检查和写回时需确认' },
  full: { label: '完全权限', title: '允许检查、应用已接受的变更和修改所选附件，无需逐项确认' },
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
  value,
  onChange,
  disabled,
}: {
  value: Access
  onChange: (v: Access) => void
  disabled: boolean
}) {
  return (
    <Dropdown
      trigger={['click']}
      disabled={disabled}
      menu={{
        selectable: true,
        selectedKeys: [value],
        onClick: ({ key }) => onChange(key as Access),
        items: Object.entries(permissions).map(([key, item]) => ({ key, ...item })),
      }}
    >
      <Button size="small" type="text" aria-label="选择执行权限" icon={<SafetyOutlined />}>
        {permissions[value].label}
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
  onCreate(): void
  onSelect: (id?: string) => void
  onBound: () => void
}
export function ChatContext({ project, projects, disabled, binding, onCreate, onSelect, onBound }: Props) {
  return (
    <div className={styles.context}>
      <span className={styles.local}>
        <DesktopOutlined />
        本机
      </span>
      <Dropdown
        trigger={['click']}
        disabled={disabled}
        menu={{
          selectable: true,
          selectedKeys: [project?.id ?? 'none'],
          style: { maxHeight: '55vh', overflowY: 'auto', maxWidth: 350 },
          items: [
            { key: 'none', label: '不在项目中' },
            ...projects.map((p) => ({ key: p.id, label: p.name, icon: <FolderOpenOutlined /> })),
            { type: 'divider' },
            { key: 'add', icon: <PlusOutlined />, label: '新建项目…' },
          ],
          onClick: ({ key }) => {
            if (key === 'add') onCreate()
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
                    content: '更换后，原目录中的任务将无法继续或写回。',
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
