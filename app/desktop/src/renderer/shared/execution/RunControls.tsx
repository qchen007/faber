import { LoadingOutlined, RedoOutlined } from '@ant-design/icons'
import { type Entry, isActive } from '@faber/sdk'
import { App, Button } from 'antd'
import { client, explain } from '../../state/client'
import styles from './RunControls.module.css'

interface Props {
  entry: Entry
  paused?: boolean
  canRetry: boolean
  onRetry(taskId: string): void
}

export function RunControls({ entry: { task, run }, paused, canRetry, onRetry }: Props) {
  const { message } = App.useApp()
  if (
    run.agent?.spec.selectionIds.length &&
    !run.agent.hasEffects &&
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
  if (!isActive(run.status) && run.status !== 'completed') {
    if (run.agent?.spec.export) return <small>请在修订中重新导出。</small>
    if (run.agent?.hasEffects || run.agent?.outcome === 'unknown')
      return <small>请核对执行结果后再发送新请求。</small>
  }
  if (run.status === 'completed') return null
  const active = isActive(run.status)
  return (
    <div className={styles.controls}>
      {active ? (
        <span role="status">
          {!paused && <LoadingOutlined />}{' '}
          {paused ? '已暂停' : run.status === 'queued' ? '等待执行' : '正在执行'}
        </span>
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
