import { DeleteOutlined, EditOutlined, PlayCircleOutlined } from '@ant-design/icons'
import type { Schedule } from '@faber/sdk'
import { Button, Switch } from 'antd'
import { days, frequencies } from './labels'
import styles from './Schedules.module.css'

interface Props {
  item: Schedule
  projectName?: string
  canRun: boolean
  onToggle(enabled: boolean): void
  onRun(): void
  onHistory(): void
  onEdit(): void
  onRemove(): void
}

export function ScheduleCard({
  item,
  projectName,
  canRun,
  onToggle,
  onRun,
  onHistory,
  onEdit,
  onRemove,
}: Props) {
  return (
    <section className={styles.card}>
      <div className={styles.heading}>
        <strong>{item.name}</strong>
        <small>{item.enabled ? '已启用' : '已暂停'}</small>
        <Switch aria-label={`启用 ${item.name}`} checked={item.enabled} onChange={onToggle} />
      </div>
      <p>
        {item.frequency === 'weekly' ? `每${days[item.weekday]}` : frequencies[item.frequency]} {item.time}
        {projectName && ` · ${projectName}`}
      </p>
      <code>{item.command}</code>
      <div className={styles.actions}>
        <Button size="small" icon={<PlayCircleOutlined />} disabled={!canRun} onClick={onRun}>
          立即执行
        </Button>
        <Button size="small" type="text" onClick={onHistory}>
          运行记录
        </Button>
        <div className={styles.manage}>
          <Button
            size="small"
            type="text"
            aria-label="编辑定时任务"
            icon={<EditOutlined />}
            onClick={onEdit}
          />
          <Button
            size="small"
            type="text"
            aria-label="删除定时任务"
            icon={<DeleteOutlined />}
            onClick={onRemove}
          />
        </div>
      </div>
    </section>
  )
}
