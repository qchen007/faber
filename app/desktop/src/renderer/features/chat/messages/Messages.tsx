import { ArrowDownOutlined, FileTextOutlined } from '@ant-design/icons'
import { type Entry, isActive, type ModelProgress } from '@faber/sdk'
import { Button } from 'antd'
import { useLayoutEffect, useRef, useState } from 'react'
import { AgentTimeline } from '../../../shared/execution/AgentTimeline'
import { RunControls } from '../../../shared/execution/RunControls'
import { Markdown } from '../../../shared/markdown/Markdown'
import { ResourceText } from '../../../shared/panel/context'
import styles from './Messages.module.css'

interface Props {
  turns: Entry[]
  progress: Record<string, ModelProgress>
  showReasoning?: boolean
  contextStartTaskId?: string
  contextStartRunId?: string
  onResend?(input: string): void
  onRetry(taskId: string): void
  onOpenDraft(artifactId: string): void
  canRetry: boolean
}

export function Messages({
  turns,
  progress,
  showReasoning = true,
  onOpenDraft,
  contextStartTaskId,
  contextStartRunId,
  onResend,
  ...controls
}: Props) {
  const list = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(true)
  const last = turns.at(-1)?.run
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
          const prompt = task.input
          return (
            <article key={run.runId}>
              {prompt && (
                <p className={styles.user}>
                  <ResourceText text={prompt} />
                </p>
              )}
              {run.agent &&
                (run.agent.spec.tools || run.agent.spec.export || run.agent.outcome === 'partial') && (
                  <AgentTimeline key={run.runId} run={run} showReasoning={showReasoning} />
                )}
              {run.model &&
              (run.status === 'completed' || (isActive(run.status) && progress[run.runId]?.text)) ? (
                <Markdown
                  streaming={isActive(run.status)}
                  text={run.status === 'completed' ? run.text : (progress[run.runId]?.text ?? '')}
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
              {((!run.agent?.spec.tools && !run.agent?.spec.export) || !isActive(run.status)) && (
                <RunControls entry={entry} paused={progress[run.runId]?.paused} {...controls} />
              )}
              {!run.agent?.hasEffects &&
                run.model &&
                onResend &&
                !isActive(run.status) &&
                run.status !== 'completed' && (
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
