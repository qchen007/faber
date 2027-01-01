import { ArrowDownOutlined, FileTextOutlined } from '@ant-design/icons'
import { type Entry, isActive } from '@faber/sdk'
import { Button } from 'antd'
import { useLayoutEffect, useRef, useState } from 'react'
import { AgentTimeline } from '../../../shared/execution/AgentTimeline'
import { RunControls } from '../../../shared/execution/RunControls'
import { Markdown } from '../../../shared/markdown/Markdown'
import { ResourceText } from '../../../shared/panel/context'
import type { Review } from '../coding/Review'
import styles from './Messages.module.css'

interface Props {
  turns: Entry[]
  review: Review
  progress: Record<string, string>
  contextStartTaskId?: string
  contextStartRunId?: string
  onResend?(input: string): void
  onCancel(runId: string): void
  onRetry(taskId: string): void
  onOpenDraft(artifactId: string): void
  canRetry: boolean
}

export function Messages({
  turns,
  review,
  progress,
  onOpenDraft,
  contextStartTaskId,
  contextStartRunId,
  onResend,
  ...controls
}: Props) {
  const list = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(true)
  const last = turns.at(-1)?.run
  const latest = new Map(turns.map((e) => [e.task.taskId, e.run.runId]))
  const boundary = turns.findLastIndex((entry) =>
    contextStartRunId ? entry.run.runId === contextStartRunId : entry.task.taskId === contextStartTaskId,
  )
  useLayoutEffect(() => {
    if ((last || Object.keys(progress).length) && following && list.current)
      list.current.scrollTop = list.current.scrollHeight
  }, [last, following, progress])
  useLayoutEffect(() => {
    const panel = list.current
    const article = panel?.lastElementChild
    if (!following || !panel || !article || !last) return
    let height = panel.scrollHeight
    const observer = new ResizeObserver(() => {
      // A throttled Markdown render may finish after the user has scrolled up.
      if (height - panel.clientHeight - panel.scrollTop < 48) panel.scrollTop = panel.scrollHeight
      height = panel.scrollHeight
    })
    observer.observe(article)
    return () => observer.disconnect()
  }, [following, last])

  return (
    <section className={styles.panel} aria-label="聊天消息">
      <div
        className={styles.messages}
        ref={list}
        role="log"
        aria-label="消息记录"
        onClickCapture={({ target, currentTarget: node }) => {
          // Expanding a step is a reading action. Keep its heading anchored during the resize.
          if (!(target instanceof Element) || !target.closest('summary,[data-expand]')) return
          setFollowing(false)
          requestAnimationFrame(() =>
            setFollowing(node.scrollHeight - node.clientHeight - node.scrollTop < 48),
          )
        }}
        onScroll={({ currentTarget: node }) => {
          setFollowing(node.scrollHeight - node.clientHeight - node.scrollTop < 48)
        }}
      >
        {turns.map((entry, index) => {
          const { task, run, artifactId } = entry
          const spec = run.agent?.spec
          const coding = spec?.mode === 'coding' ? spec : undefined
          const prompt =
            !coding || coding.purpose === 'work'
              ? task.input
              : coding.purpose === 'continue'
                ? coding.feedback || '从检查点继续'
                : undefined
          return (
            <article key={run.runId}>
              {prompt && (
                <p className={styles.user}>
                  <ResourceText text={prompt} />
                </p>
              )}
              {coding && !prompt && (
                <small>
                  {coding.purpose === 'apply'
                    ? '核对并应用'
                    : coding.purpose === 'reverse'
                      ? '生成反向差异'
                      : '核对磁盘'}{' '}
                  · {task.input}
                </small>
              )}
              {run.agent && isActive(run.status) && progress[run.runId] && (
                <p className={styles.update}>{progress[run.runId]}</p>
              )}
              {run.agent && (
                <AgentTimeline
                  key={run.runId}
                  run={run}
                  onCancel={controls.onCancel}
                  onChange={review.pick}
                  checks={review.taskId === task.taskId ? review.checks : undefined}
                />
              )}
              {run.model &&
              (run.status === 'completed' || (!run.agent && isActive(run.status) && progress[run.runId])) ? (
                <Markdown
                  streaming={isActive(run.status)}
                  text={run.status === 'completed' ? run.text : (progress[run.runId] ?? '')}
                />
              ) : (
                !isActive(run.status) && (
                  <p
                    className={run.status === 'failed' ? styles.error : artifactId ? styles.draft : undefined}
                  >
                    <ResourceText text={run.text} />
                  </p>
                )
              )}
              {artifactId && (
                <Button icon={<FileTextOutlined />} onClick={() => onOpenDraft(artifactId)}>
                  查看与修订草稿
                </Button>
              )}
              {coding &&
                latest.get(task.taskId) === run.runId &&
                (review.taskId === task.taskId ? (
                  review.card
                ) : (
                  <Button size="small" onClick={() => review.pick(task.taskId)}>
                    查看任务详情
                  </Button>
                ))}
              {(!run.agent || !isActive(run.status)) && <RunControls entry={entry} {...controls} />}
              {!run.agent && run.model && onResend && !isActive(run.status) && run.status !== 'completed' && (
                <Button
                  size="small"
                  type="link"
                  disabled={!controls.canRetry}
                  onClick={() => onResend(task.input)}
                >
                  使用当前模型重新发送
                </Button>
              )}
              {index === boundary && <div className={styles.boundary}>上下文已重置，后续对话从这里开始</div>}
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
