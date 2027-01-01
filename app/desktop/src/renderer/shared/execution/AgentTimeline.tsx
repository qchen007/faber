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
import { type CheckReport, type Entry, isActive, type RunEvent } from '@faber/sdk'
import { App, Button } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { client, explain } from '../../state/client'
import { usePanel } from '../panel/context'
import styles from './AgentTimeline.module.css'
import { checkLabels, currentAction, elapsed, projectSteps, type Step, summarize } from './projection'

const icons = {
  list: FolderOpenOutlined,
  read: FileTextOutlined,
  search: SearchOutlined,
  check: CheckCircleOutlined,
  change: DiffOutlined,
  diff: DiffOutlined,
  comparison: ProfileOutlined,
  action: ProfileOutlined,
  issue: ExclamationCircleOutlined,
}

function StepRow({ step, run, onChange }: Pick<Props, 'run' | 'onChange'> & { step: Step }) {
  const panel = usePanel()
  const spec = run.agent?.spec
  const linked =
    panel?.target?.kind === 'project' &&
    spec?.mode === 'coding' &&
    spec.bindingId === panel.target.bindingId &&
    spec.generation === panel.target.generation &&
    (step.kind === 'read' || step.kind === 'search' || step.kind === 'check')
  const Icon = step.tone === 'error' ? ExclamationCircleOutlined : icons[step.kind]
  return (
    <li className={styles.row} data-tone={step.tone}>
      <Icon />
      <div className={styles.body}>
        <span>{step.title}</span>
        {step.files?.map(({ path, line, lines }, i) => {
          const text = step.kind === 'search' && line ? `${path}:${line}` : path
          return (
            <span className={styles.file} key={path + i}>
              {panel && (linked || step.changeId) ? (
                <button
                  type="button"
                  className="plain resource-link"
                  title={step.changeId ? `查看所在版本的差异 ${text}` : `查看磁盘文件 ${text}`}
                  onClick={() => {
                    if (step.changeId) {
                      onChange(run.taskId, step.changeId)
                      panel.open({ kind: 'changes' })
                    } else panel.open({ kind: 'file', path, line, source: !!line })
                  }}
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

// Check logs are protected work records. Read them only for a failed check, by task and index.
function CheckProblem({ step, taskId, checks }: { step: Step; taskId: string; checks?: CheckReport[] }) {
  const [report, setReport] = useState<CheckReport>()
  const index = step.check?.index
  const selected = index === undefined ? undefined : checks?.[index]
  useEffect(() => {
    if (selected || index === undefined) return
    let live = true
    void client
      .readTask(taskId)
      .then(({ detail }) => {
        if (live) setReport(detail.checks[index])
      })
      .catch(() => {
        /* The recorded status remains available when history is locked. */
      })
    return () => {
      live = false
    }
  }, [taskId, index, selected])
  const log = (selected ?? report)?.log.trim()
  const reason = log?.split('\n')[0]?.slice(0, 180)
  return (
    <div role="alert" className={styles.notice}>
      <ExclamationCircleOutlined />
      <div>
        <strong>
          检查{step.check ? checkLabels[step.check.result] : step.note} · {step.files?.[0]?.path}
        </strong>
        {reason && <div>{reason}</div>}
        {log && log !== reason && (
          <details>
            <summary>查看失败详情</summary>
            <pre>{log}</pre>
          </details>
        )}
      </div>
    </div>
  )
}

type Props = Pick<Entry, 'run'> & {
  onCancel(runId: string): void
  onChange(taskId: string, changeId: string): void
  checks?: CheckReport[]
}
export function AgentTimeline({ run, onCancel, onChange, checks }: Props) {
  const [events, setEvents] = useState<RunEvent[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const [all, showAll] = useState(false)
  const steps = useMemo(() => projectSteps(events), [events])
  const summary = summarize(steps)
  const panel = usePanel()
  const { message } = App.useApp()
  const a = run.agent
  const callId = a?.callId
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
  const active = isActive(run.status)
  const paused = a.phase === 'paused'
  const approval = active && !!a.approvalId
  const unknown = a.outcome === 'unknown'
  const partial = a.outcome === 'partial'
  const problem = summary.failed
  const lastIssue = steps.findLast((s) => s.kind === 'issue')
  const time = elapsed(events)
  const extra = steps.length - 7
  if (!active && !steps.length && !failed && !unknown && !partial) return null
  return (
    <div className={styles.timeline}>
      {!!steps.length && (
        <details className={styles.flow} key={active ? 'live' : 'done'} open={active}>
          <summary>
            <RightOutlined />
            <span>{summary.text}</span>
            {time && <time>· {time}</time>}
          </summary>
          <div className={styles.steps}>
            {extra > 0 && !all && (
              <button type="button" data-expand className="plain" onClick={() => showAll(true)}>
                显示更早的 {extra} 项操作
              </button>
            )}
            <ol>
              {(all ? steps : steps.slice(-7)).map((step) => (
                <StepRow key={step.key} step={step} run={run} onChange={onChange} />
              ))}
            </ol>
            {panel && (
              <button
                type="button"
                className={`plain ${styles.log}`}
                onClick={() => panel.open({ kind: 'log' })}
              >
                查看 Agent 输出
              </button>
            )}
          </div>
        </details>
      )}
      {failed && (
        <Button size="small" onClick={() => retry(attempt + 1)}>
          重新读取执行记录
        </Button>
      )}
      {problem && <CheckProblem step={problem} key={problem.key} taskId={run.taskId} checks={checks} />}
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
      {active && (
        <div className={styles.controls}>
          {!approval && (
            <span role="status">
              {!paused && <LoadingOutlined />} {currentAction(run)}
            </span>
          )}
          {run.status === 'running' && (
            <Button
              size="small"
              onClick={() =>
                void client
                  .control(paused ? 'resume' : 'pause', run.runId, a.controlVersion)
                  .catch((cause) => message.error(explain(cause)))
              }
            >
              {paused ? '继续运行' : '暂停运行'}
            </Button>
          )}
          <Button size="small" onClick={() => onCancel(run.runId)}>
            取消运行
          </Button>
        </div>
      )}
    </div>
  )
}
