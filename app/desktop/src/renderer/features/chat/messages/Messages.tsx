import { useEffect, useRef } from 'react'
import { Button } from 'antd'
import { FileTextOutlined } from '@ant-design/icons'
import { isActive, type Entry } from '@faber/sdk'
import { Mark } from '../../../shared/Brand'
import { RunControls } from '../../../shared/execution/RunControls'

interface Props {
  turns: Entry[]
  onCancel(runId: string): void
  onRetry(taskId: string): void
  onOpen(artifactId: string): void
  busy: boolean
}

export function Messages({ turns, onOpen, ...controls }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)?.run
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [last?.runId, last?.sequence])
  return <div className="messages" ref={list} aria-live="polite">
    {turns.map(entry => {
      const { task, run, artifactId } = entry
      return <article key={run.runId}>
        <p className="user">{task.input}</p>
        <div className="author"><Mark />Faber</div>
        {!isActive(run.status) && <p className={run.status === 'failed' ? 'error' : artifactId ? 'draft-body' : ''}>{run.text}</p>}
        {artifactId && <Button icon={<FileTextOutlined />} onClick={() => onOpen(artifactId)}>查看与修订草稿</Button>}
        <RunControls entry={entry} {...controls} />
      </article>
    })}
  </div>
}
