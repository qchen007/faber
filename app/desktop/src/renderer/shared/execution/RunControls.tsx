import { Button } from 'antd'
import { LoadingOutlined, RedoOutlined, StopOutlined } from '@ant-design/icons'
import { isActive, type Entry } from '@faber/sdk'

interface Props {
  entry: Entry
  busy: boolean
  onRetry(id: string): void
  onCancel(id: string): void
}

export function RunControls({ entry: { task, run }, busy, onRetry, onCancel }: Props) {
  if (run.status === 'completed') return null
  const active = isActive(run.status)
  return <div className="controls">
    {active && <span><LoadingOutlined /> {run.status === 'queued' ? '等待执行' : '正在执行'}</span>}
    {active
      ? <Button size="small" icon={<StopOutlined />} onClick={() => onCancel(run.runId)}>取消运行</Button>
      : <Button size="small" icon={<RedoOutlined />} disabled={busy} onClick={() => onRetry(task.taskId)}>重试</Button>}
  </div>
}
