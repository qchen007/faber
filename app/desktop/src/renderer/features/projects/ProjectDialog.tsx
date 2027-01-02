import type { Project } from '@faber/sdk'
import { App, Button, Input, Modal, Spin } from 'antd'
import { useState } from 'react'
import { client, explain } from '../../state/client'
import { useBinding } from '../../state/use-binding'
import styles from './ProjectTree.module.css'

interface Props {
  project: Project
  onSave(project: Project): Promise<boolean>
  onClose(): void
  onBound(): void
}

export function ProjectDialog({ project, onSave, onClose, onBound }: Props) {
  const { modal, message } = App.useApp()
  const { binding, loaded, refresh } = useBinding(project.id)
  const [name, setName] = useState(project.name)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)

  async function update(remove = false) {
    setBusy(true)
    try {
      if (remove && binding) await client.unbindWorkspace(binding.bindingId, binding.generation)
      else if (!(await client.pickWorkspace(project.id))) return
      refresh()
      onBound()
    } catch (error) {
      void message.error(explain(error))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    const value = name.trim()
    if (!value) {
      void message.warning('请输入名称')
      return
    }
    setSaving(true)
    try {
      if (value !== project.name && !(await onSave({ ...project, name: value }))) return
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title="编辑项目"
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      onOk={() => void save()}
      onCancel={onClose}
    >
      <div className={styles.dialog}>
        <label>
          <span>项目名称</span>
          <Input
            aria-label="项目名称"
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className={styles.directory}>
          <span>项目目录</span>
          {!loaded ? (
            <Spin size="small" />
          ) : binding ? (
            <>
              <p title={binding.root}>
                {binding.branch === '非 Git 目录' ? '项目目录' : binding.branch} · {binding.root}
              </p>
              <div className={styles.directoryActions}>
                <Button
                  size="small"
                  loading={busy}
                  onClick={() =>
                    modal.confirm({
                      title: '更换项目目录？',
                      content: '更换后，原目录中的任务将无法继续或写回。',
                      okText: '选择目录',
                      cancelText: '取消',
                      onOk: () => update(),
                    })
                  }
                >
                  更换目录
                </Button>
                <Button
                  size="small"
                  danger
                  loading={busy}
                  onClick={() =>
                    modal.confirm({
                      title: '解除目录绑定？',
                      content: '历史记录会保留，旧任务将无法继续或写回。',
                      okText: '解除绑定',
                      cancelText: '取消',
                      onOk: () => update(true),
                    })
                  }
                >
                  解除绑定
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>尚未绑定目录</p>
              <Button size="small" loading={busy} onClick={() => void update()}>
                绑定目录
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
