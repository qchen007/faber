import { ArrowDownOutlined, FileTextOutlined } from '@ant-design/icons'
import { type Entry, isActive } from '@faber/sdk'
import { Button } from 'antd'
import { useLayoutEffect, useRef, useState } from 'react'
import { Mark } from '../../../shared/Brand'
import { RunControls } from '../../../shared/execution/RunControls'
import styles from './Messages.module.css'

interface Props {
  turns: Entry[]
  progress: Record<string, string>
  onCancel(runId: string): void
  onRetry(taskId: string): void
  onOpenDraft(artifactId: string): void
  canRetry: boolean
}

export function Messages({ turns, progress, onOpenDraft, ...controls }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(true)
  const last = turns.at(-1)?.run
  useLayoutEffect(() => {
    if ((last || Object.keys(progress).length) && following && list.current)
      list.current.scrollTop = list.current.scrollHeight
  }, [last, following, progress])

  return (
    <section className={styles.panel} aria-label="聊天消息">
      <div
        className={styles.messages}
        ref={list}
        role="log"
        aria-label="消息记录"
        onScroll={({ currentTarget: node }) => {
          setFollowing(node.scrollHeight - node.clientHeight - node.scrollTop < 48)
        }}
      >
        {turns.map((entry) => {
          const { task, run, artifactId } = entry
          return (
            <article key={run.runId}>
              <p className={styles.user}>{task.input}</p>
              <div className={styles.author}>
                <Mark />
                {run.model?.name ?? 'Faber'}
              </div>
              {isActive(run.status) && progress[run.runId] && <p>{progress[run.runId]}</p>}
              {!isActive(run.status) && (
                <p className={run.status === 'failed' ? styles.error : artifactId ? styles.draft : undefined}>
                  {run.text}
                </p>
              )}
              {artifactId && (
                <Button icon={<FileTextOutlined />} onClick={() => onOpenDraft(artifactId)}>
                  查看与修订草稿
                </Button>
              )}
              <RunControls entry={entry} {...controls} />
            </article>
          )
        })}
      </div>
      {!following && (
        <Button className={styles.jump} icon={<ArrowDownOutlined />} onClick={() => setFollowing(true)}>
          回到底部
        </Button>
      )}
    </section>
  )
}
