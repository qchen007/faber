import { ClockCircleOutlined, PlusOutlined } from '@ant-design/icons'
import type { Project, Schedule, Suggestion } from '@faber/sdk'
import { App, Button } from 'antd'
import { useState } from 'react'
import { isScheduleOption, splitCommand } from '../../shared/commands'
import page from '../../shared/Page.module.css'
import { ScheduleCard } from './ScheduleCard'
import { ScheduleForm } from './ScheduleForm'
import styles from './Schedules.module.css'

interface Props {
  schedules: Schedule[]
  projects: Project[]
  commands: Suggestion[]
  persistent: boolean
  ready: boolean
  canRun: boolean
  onOpenChat(sessionId: string): void
  onSave(schedule: Schedule): Promise<boolean>
  onRemove(id: string): Promise<boolean>
  onRun(schedule: Schedule): Promise<boolean>
}

export function Schedules({
  schedules,
  projects,
  commands,
  persistent,
  ready,
  canRun,
  onOpenChat,
  onSave,
  onRemove,
  onRun,
}: Props) {
  const { modal, message } = App.useApp()
  const [editing, setEditing] = useState<{ mode: 'create' | 'edit'; item: Schedule }>()
  const options = commands.filter((c) => isScheduleOption(c.name))

  const available = new Set(options.map((command) => command.name))

  function create() {
    const command = options.find((c) => c.name === '/version') ?? options[0]
    if (!command) return
    setEditing({
      mode: 'create',
      item: {
        id: crypto.randomUUID(),
        name: '',
        projectId: null,
        frequency: 'daily',
        time: '09:00',
        weekday: 1,
        command: command.name,
        enabled: true,
      },
    })
  }

  function remove(id: string) {
    modal.confirm({
      title: '删除定时任务？',
      content: '后续不会再触发。已有记录和草稿会作为普通聊天保留。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      async onOk() {
        if (!(await onRemove(id))) throw new Error('remove failed')
      },
    })
  }

  return (
    <section className={page.page}>
      <div className={page.title}>
        <h1>定时任务</h1>
        <Button type="primary" disabled={!ready || !options.length} icon={<PlusOutlined />} onClick={create}>
          新建定时任务
        </Button>
      </div>
      <p className={styles.quiet}>
        应用运行时，按本机时间执行本地命令。{!persistent && '当前为临时会话，退出后计划和记录会清空。'}
      </p>
      {!schedules.length && (
        <div className={`${page.empty} ${styles.empty}`}>
          <ClockCircleOutlined />
          <h2>还没有定时任务</h2>
          <p>选择一个本地命令，设置重复周期和执行时间。</p>
        </div>
      )}
      {schedules.map((item) => (
        <ScheduleCard
          key={item.id}
          item={item}
          projectName={projects.find((p) => p.id === item.projectId)?.name}
          canRun={canRun && available.has(splitCommand(item.command).name)}
          onToggle={(enabled) => onSave({ ...item, enabled })}
          onRun={async () => {
            if (await onRun(item)) void message.success('已提交，可在运行记录查看结果')
          }}
          onHistory={() => onOpenChat(item.id)}
          onEdit={() => setEditing({ mode: 'edit', item })}
          onRemove={() => remove(item.id)}
        />
      ))}
      {editing && (
        <ScheduleForm
          {...editing}
          commands={options}
          projects={projects}
          onSave={onSave}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  )
}
