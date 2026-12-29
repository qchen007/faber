import type { Project, Schedule, Suggestion } from '@faber/sdk'
import { Input, Modal, Select } from 'antd'
import { useState } from 'react'
import { expectsName, splitCommand } from '../../shared/commands'
import { days, frequencies } from './labels'
import styles from './Schedules.module.css'

interface Props {
  mode: 'create' | 'edit'
  item: Schedule
  commands: Suggestion[]
  projects: Project[]
  onSave(schedule: Schedule): Promise<boolean>
  onClose(): void
}

export function ScheduleForm({ mode, item, commands, projects, onSave, onClose }: Props) {
  const [rule, setRule] = useState(item)
  const [saving, setSaving] = useState(false)
  const parts = splitCommand(item.command)
  const [kind, setKind] = useState(parts.name)
  const [argument, setArgument] = useState(parts.argument)
  const needsName = expectsName(kind)
  const valid =
    rule.name.trim() && rule.time && (!needsName || argument.trim()) && commands.some((c) => c.name === kind)

  function patch(value: Partial<Schedule>) {
    setRule((previous) => ({ ...previous, ...value }))
  }

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    try {
      const command = needsName ? `${kind} ${argument.trim()}` : kind
      if (await onSave({ ...rule, command })) onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={mode === 'edit' ? '编辑定时任务' : '新建定时任务'}
      onCancel={onClose}
      confirmLoading={saving}
      onOk={save}
      okText="保存计划"
      cancelText="取消"
      okButtonProps={{ disabled: !valid }}
    >
      <div className={styles.form}>
        <label>
          任务名称
          <Input
            autoFocus
            maxLength={100}
            placeholder="给任务起个名字"
            value={rule.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <label>
          执行命令
          <Select
            virtual={false}
            aria-label="执行命令"
            value={kind}
            onChange={setKind}
            options={commands.map((c) => ({ value: c.name, label: `${c.description}  ${c.name}` }))}
          />
        </label>
        {needsName && (
          <label>
            草稿名称
            <Input value={argument} maxLength={64} onChange={(e) => setArgument(e.target.value)} />
          </label>
        )}
        <div className={styles.line}>
          <label>
            重复
            <Select
              virtual={false}
              aria-label="重复"
              value={rule.frequency}
              onChange={(frequency) => patch({ frequency })}
              options={Object.entries(frequencies).map(([value, label]) => ({ value, label }))}
            />
          </label>
          {rule.frequency === 'weekly' && (
            <label>
              日期
              <Select
                virtual={false}
                aria-label="日期"
                value={rule.weekday}
                options={days.map((label, value) => ({ label, value }))}
                onChange={(weekday) => patch({ weekday })}
              />
            </label>
          )}
          <label>
            执行时间
            <Input type="time" value={rule.time} onChange={(e) => patch({ time: e.target.value })} />
          </label>
        </div>
        <label>
          关联项目
          <Select
            virtual={false}
            aria-label="关联项目"
            value={rule.projectId ?? ''}
            onChange={(value) => patch({ projectId: value || null })}
            options={[
              { value: '', label: '无项目' },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </label>
        <p className={styles.quiet}>
          按本机时间执行。工作日指周一至周五。关闭应用后不执行，错过的计划不会补跑。
        </p>
      </div>
    </Modal>
  )
}
