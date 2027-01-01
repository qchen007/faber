import { LoadingOutlined, RedoOutlined, StopOutlined } from '@ant-design/icons'
import { type Entry, isActive } from '@faber/sdk'
import { App, Button } from 'antd'
import { client, explain } from '../../state/client'
import styles from './RunControls.module.css'

interface Props {
  entry: Entry
  canRetry: boolean
  onRetry(taskId: string): void
  onCancel(runId: string): void
}

export function RunControls({ entry: { task, run }, canRetry, onRetry, onCancel }: Props) {
  const { message } = App.useApp()
  if (
    run.agent?.spec.mode === 'agent' &&
    !run.agent.spec.patch &&
    run.agent.permission !== 'full' &&
    !isActive(run.status) &&
    run.status !== 'completed' &&
    run.agent.outcome !== 'unknown'
  ) {
    const retry = async () => {
      try {
        const picked = await client.selectSources?.(task.sessionId)
        if (picked?.length)
          await client.retry(
            task.taskId,
            crypto.randomUUID(),
            picked.map((f) => f.id),
          )
      } catch (error) {
        void message.error(explain(error))
      }
    }
    return (
      <Button size="small" disabled={!canRetry} onClick={retry}>
        重新选取资料并重试
      </Button>
    )
  }
  if (run.agent?.spec.mode === 'coding' && !isActive(run.status)) return null
  if (run.agent && !isActive(run.status) && run.status !== 'completed')
    return (
      <small>{run.agent.spec.mode === 'agent' ? '请重新选择资料后发送。' : '请在修订中重新导出。'}</small>
    )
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
