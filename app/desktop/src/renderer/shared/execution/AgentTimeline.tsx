import { type Entry, isActive, type RunEvent } from '@faber/sdk'
import { App, Button } from 'antd'
import { useEffect, useState } from 'react'
import { client, explain } from '../../state/client'

export function AgentTimeline({ run }: Pick<Entry, 'run'>) {
  const [events, setEvents] = useState<RunEvent[]>([])
  const { message } = App.useApp()
  const a = run.agent
  const callId = a?.callId
  const after = events.at(-1)?.sequence ?? 0
  useEffect(() => {
    if (after >= run.sequence) return
    let stale = false
    void client
      .events(run.runId, after)
      .then((items) => {
        if (!stale && items.length) setEvents((old) => [...old, ...items])
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [after, run.runId, run.sequence])
  if (!a) return null
  const paused = a.phase === 'paused'
  return (
    <div>
      <details>
        <summary>
          {a.spec.mode === 'agent'
            ? `Agent · 第 ${a.turn} 轮 · ${a.tools} 次工具请求 · ${a.tokens} Token`
            : '导出'}
          {' · '}
          {paused ? '已暂停' : a.detail}
        </summary>
        <ol>
          {events
            .filter((e) => e.progress?.detail)
            .map((e) => (
              <li key={e.sequence}>{e.progress?.detail}</li>
            ))}
        </ol>
      </details>
      {isActive(run.status) && a.approvalId && <div role="status">请在系统审批窗口确认范围</div>}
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
