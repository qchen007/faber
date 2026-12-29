import { LoadingOutlined, RedoOutlined, StopOutlined } from '@ant-design/icons'
import { type Entry, isActive } from '@faber/sdk'
import { Button } from 'antd'
import styles from './RunControls.module.css'

interface Props {
  entry: Entry
  canRetry: boolean
  onRetry(taskId: string): void
  onCancel(runId: string): void
}

export function RunControls({ entry: { task, run }, canRetry, onRetry, onCancel }: Props) {
  if (run.status === 'completed') return null
  const active = isActive(run.status)
  return (
    <div className={styles.controls}>
      {active && (
        <span>
          <LoadingOutlined /> {run.status === 'queued' ? '等待执行' : '正在执行'}
        </span>
      )}
      {active ? (
        <Button size="small" icon={<StopOutlined />} onClick={() => onCancel(run.runId)}>
          取消运行
        </Button>
      ) : (
        <Button
          size="small"
          icon={<RedoOutlined />}
          disabled={!canRetry}
          onClick={() => onRetry(task.taskId)}
        >
          重试
        </Button>
      )}
    </div>
  )
}
