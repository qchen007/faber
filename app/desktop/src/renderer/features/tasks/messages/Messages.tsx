import { useEffect, useRef } from 'react'
import { Button } from 'antd'
import { isActive } from '@faber/sdk'
import type { Thread } from '../threads'

interface Props extends Pick<Thread, 'turns'> {
  onCancel(runId: string): void
  onRetry(taskId: string): void
  onOpen(artifactId: string): void
  busy: boolean
}

export function Messages({ turns, onCancel, onRetry, onOpen, busy }: Props) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [turns])
  return (
    <div className="messages" ref={list} aria-live="polite">
      {turns.map(({ task, run, artifactId }) => (
        <article key={run.runId}>
          <p className="user">{task.input}</p>
          <strong>Faber</strong>
          <p className={run.status === 'failed' ? 'error' : ''}>
            {isActive(run.status) ? '正在执行…' : run.text}
          </p>
          {artifactId && <Button size="small" onClick={() => onOpen(artifactId)}>查看与修订草稿</Button>}
          {isActive(run.status)
            ? <Button size="small" onClick={() => onCancel(run.runId)}>取消运行</Button>
            : run.status !== 'completed' &&
              <Button size="small" disabled={busy} onClick={() => onRetry(task.taskId)}>重试</Button>}
        </article>
      ))}
    </div>
  )
}
