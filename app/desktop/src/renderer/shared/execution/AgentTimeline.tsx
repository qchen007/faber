import { LoadingOutlined, ProfileOutlined, SafetyOutlined } from '@ant-design/icons'
import { type Entry, isActive, type RunEvent } from '@faber/sdk'
import { App, Button } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { client, explain } from '../../state/client'
import { ResourceText, usePanel } from '../panel/context'
import styles from './AgentTimeline.module.css'
import { projectSteps } from './projection'

export function AgentTimeline({ run }: Pick<Entry, 'run'>) {
  const [events, setEvents] = useState<RunEvent[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const groups = useMemo(() => projectSteps(events), [events])
  const panel = usePanel()
  const { message } = App.useApp()
  const a = run.agent
  const callId = a?.callId
  const after = events.at(-1)?.sequence ?? 0
  useEffect(() => {
    if (attempt) setFailed(false)
    if (after >= run.sequence) return
    let stale = false
    void client
      .events(run.runId, after)
      .then((items) => {
        if (!stale && items.length) setEvents((old) => [...old, ...items])
      })
      .catch(() => {
        if (!stale) setFailed(true)
      })
    return () => {
      stale = true
    }
  }, [after, run.runId, run.sequence, attempt])
  if (!a) return null
  const paused = a.phase === 'paused'
  return (
    <div className={styles.timeline}>
      <details>
        <summary>
          {isActive(run.status) && !paused && !a.approvalId ? <LoadingOutlined /> : <ProfileOutlined />}{' '}
          {a.spec.mode === 'export'
            ? '导出'
            : a.spec.mode === 'coding' && !run.model
              ? '本地操作'
              : `Agent · 第 ${a.turn} 轮 · ${a.tools} 次工具请求 · ${a.tokens} Token`}
          {' · '}
          {paused ? '已暂停' : a.detail}
        </summary>
        <div className={styles.groups}>
          {groups.map((g) => (
            <details key={g.key}>
              <summary>
                {g.title} · {g.records.length === 1 ? g.records[0]?.detail : `${g.records.length} 条记录`}
              </summary>
              {g.records.map((r) => (
                <div key={r.sequence}>
                  <small>#{r.sequence}　</small>
                  <ResourceText text={r.detail} />
                </div>
              ))}
            </details>
          ))}
          {failed && (
            <Button size="small" onClick={() => retry(attempt + 1)}>
              重新读取执行记录
            </Button>
          )}
          {panel && (
            <Button size="small" type="link" onClick={() => panel.open({ kind: 'log' })}>
              查看 Agent 输出
            </Button>
          )}
        </div>
      </details>
      {isActive(run.status) && a.approvalId && (
        <div role="status" className={styles.approval}>
          <SafetyOutlined /> 等待授权 · 请在系统审批窗口确认范围
        </div>
      )}
      {!isActive(run.status) && callId && a.outcome === 'unknown' && (
        <Button
          size="small"
          onClick={() =>
            void client.reconcileCall(run.runId, callId).catch((cause) => message.error(explain(cause)))
          }
        >
          核对外部操作
        </Button>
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
    </div>
  )
}
