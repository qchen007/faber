import {
  CheckCircleOutlined,
  DiffOutlined,
  ExclamationCircleOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  LoadingOutlined,
  ProfileOutlined,
  RightOutlined,
  SafetyOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { type Entry, isActive, type RunEvent } from '@faber/sdk'
import { App, Button } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { client, explain } from '../../state/client'
import { Markdown } from '../markdown/Markdown'
import { usePanel } from '../panel/context'
import styles from './AgentTimeline.module.css'
import {
  checkLabels,
  currentAction,
  elapsed,
  groupLabel,
  projectTimeline,
  type Step,
  summarize,
  timelineLabel,
} from './projection'
import { StepResult } from './StepResult'

const icons = {
  list: FolderOpenOutlined,
  read: FileTextOutlined,
  search: SearchOutlined,
  check: CheckCircleOutlined,
  command: ProfileOutlined,
  change: DiffOutlined,
  diff: DiffOutlined,
  comparison: ProfileOutlined,
  action: ProfileOutlined,
  issue: ExclamationCircleOutlined,
}

function StepRow({ step, run }: Props & { step: Step }) {
  const panel = usePanel()
  const spec = run.agent?.spec.binding
  const linked =
    panel?.target?.kind === 'project' &&
    spec &&
    spec.bindingId === panel.target.bindingId &&
    spec.generation === panel.target.generation &&
    (step.kind === 'read' || step.kind === 'search' || step.kind === 'check')
  const Icon = step.tone === 'error' ? ExclamationCircleOutlined : icons[step.kind]
  const file = step.files?.[0]
  if (
    step.kind === 'read' ||
    step.kind === 'list' ||
    step.kind === 'command' ||
    step.kind === 'check' ||
    step.kind === 'change'
  ) {
    return (
      <li className={styles.row}>
        <Icon />
        <StepResult
          runId={run.runId}
          sequence={step.key}
          link={
            linked &&
            file && (
              <button
                type="button"
                className="plain resource-link"
                title={`查看磁盘文件 ${file.path}`}
                onClick={() => panel.open({ kind: 'file', path: file.path, line: file.line, source: true })}
              >
                查看磁盘文件
              </button>
            )
          }
        >
          <span>{step.title}</span>
          {file && (
            <span className={styles.file}>
              {file.path}
              {file.lines && ` +${file.lines.added} −${file.lines.removed}`}
            </span>
          )}
          {step.note && <small>{step.note}</small>}
        </StepResult>
      </li>
    )
  }
  return (
    <li className={styles.row} data-tone={step.tone}>
      <Icon />
      <div className={styles.body}>
        <span>{step.title}</span>
        {step.files?.map(({ path, line, lines }, i) => {
          const text = step.kind === 'search' && line ? `${path}:${line}` : path
          return (
            <span className={styles.file} key={path + i}>
              {panel && linked ? (
                <button
                  type="button"
                  className="plain resource-link"
                  title={`查看磁盘文件 ${text}`}
                  onClick={() => panel.open({ kind: 'file', path, line, source: !!line })}
                >
                  {text}
                </button>
              ) : (
                text
              )}
              {lines && (
                <span className={styles.stats}>
                  <span>+{lines.added}</span> −{lines.removed}
                </span>
              )}
            </span>
          )
        })}
        {step.note && <small>{step.note}</small>}
      </div>
    </li>
  )
}

type Props = Pick<Entry, 'run'>
export function AgentTimeline({ run, showReasoning = true }: Props & { showReasoning?: boolean }) {
  const [events, setEvents] = useState<RunEvent[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const { blocks, steps } = useMemo(() => projectTimeline(events, showReasoning), [events, showReasoning])
  const summary = summarize(steps)
  const { message } = App.useApp()
  const a = run.agent
  const callId = a?.callId
  const active = isActive(run.status)
  const partial = a?.outcome === 'partial'
  const unknown = a?.outcome === 'unknown'
  const lastIssue = steps.findLast((s) => s.kind === 'issue')
  const hasProblem = !!summary.failed || !!lastIssue || partial || unknown || run.status === 'failed'
  const [expanded, setExpanded] = useState(active || hasProblem)
  useEffect(() => {
    setExpanded(active || hasProblem)
  }, [active, hasProblem])
  const after = events.at(-1)?.sequence ?? 0
  const pending = after < run.sequence
  useEffect(() => {
    if (!pending) return
    if (attempt) setFailed(false)
    let stale = false
    void client
      .events(run.runId, after)
      .then((items) => {
        if (stale) return
        setFailed(!items.length)
        if (items.length) setEvents((old) => [...old, ...items])
      })
      .catch(() => {
        if (!stale) setFailed(true)
      })
    return () => {
      stale = true
    }
  }, [after, run.runId, pending, attempt])
  if (!a) return null
  const paused = a.phase === 'paused'
  const approval = active && !!a.approvalId
  const problem = summary.failed
  const time = elapsed(events, active ? undefined : run.updatedAt)
  const label = timelineLabel(run.status, time)
  if (!active && !blocks.length && !failed && !unknown && !partial) return null
  return (
    <div className={styles.timeline}>
      {!!blocks.length && (
        <details
          className={styles.process}
          open={expanded}
          onToggle={(event) => setExpanded(event.currentTarget.open)}
        >
          <summary>
            <RightOutlined />
            <span>{active ? '执行过程' : label}</span>
            {!active && time && <time>· 用时 {time}</time>}
          </summary>
          {blocks.map((block) => {
            const key = `${block.kind}-${block.key}`
            if (block.kind === 'message')
              return (
                <div key={key} className={styles.message}>
                  <Markdown text={block.text} streaming={false} />
                </div>
              )
            if (block.kind === 'approval')
              return (
                <div key={key} className={styles.granted}>
                  <SafetyOutlined /> 权限审批已通过 · {block.title}
                </div>
              )
            return (
              <details className={styles.flow} key={key}>
                <summary>
                  <RightOutlined />
                  <span>
                    {block.kind === 'tools'
                      ? groupLabel(block.steps)
                      : block.turns.length > 1
                        ? `深度思考 ${block.turns.length} 次`
                        : '深度思考'}
                  </span>
                </summary>
                <div className={styles.steps}>
                  {block.kind === 'tools' ? (
                    <ol>
                      {block.steps.map((step) => (
                        <StepRow key={step.key} step={step} run={run} />
                      ))}
                    </ol>
                  ) : (
                    block.turns.map(({ turn, text }) => (
                      <div key={turn} className={styles.reasoning}>
                        <small>第 {turn} 轮</small>
                        <Markdown text={text} streaming={false} />
                      </div>
                    ))
                  )}
                </div>
              </details>
            )
          })}
        </details>
      )}
      {failed && (
        <Button size="small" onClick={() => retry(attempt + 1)}>
          重新读取执行记录
        </Button>
      )}
      {problem && (
        <div role="alert" className={styles.notice}>
          检查{problem.check ? checkLabels[problem.check.result] : problem.note}，可展开步骤查看详情。
        </div>
      )}
      {lastIssue && !problem && run.status === 'completed' && (
        <div className={styles.notice} role="alert">
          <ExclamationCircleOutlined /> {lastIssue.title}
        </div>
      )}
      {!active && partial && (
        <div className={styles.notice} role="alert">
          <ExclamationCircleOutlined />
          {a.detail}
        </div>
      )}
      {approval && (
        <div role="status" className={`${styles.notice} ${styles.approval}`}>
          <SafetyOutlined />
          <div>
            <strong>等待授权 · {currentAction(run)}</strong>
            <div>请在系统审批窗口确认或拒绝。</div>
          </div>
        </div>
      )}
      {!active && callId && unknown && (
        <div className={styles.notice} role="alert">
          <ExclamationCircleOutlined />
          <div>
            操作结果未知，请先核对。
            <Button
              size="small"
              onClick={() =>
                void client.reconcileCall(run.runId, callId).catch((cause) => message.error(explain(cause)))
              }
            >
              核对外部操作
            </Button>
          </div>
        </div>
      )}
      {active && !approval && (
        <div className={styles.controls}>
          <span role="status">
            {!paused && <LoadingOutlined />} {currentAction(run)}
          </span>
        </div>
      )}
    </div>
  )
}
