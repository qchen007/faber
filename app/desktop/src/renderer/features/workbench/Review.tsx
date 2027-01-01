import { type ChangeSet, isActive, type Repository, type WorkOperation } from '@faber/sdk'
import { App, Button, Input, Popconfirm, Select } from 'antd'
import { useEffect, useState } from 'react'
import { AgentTimeline } from '../../shared/execution/AgentTimeline'
import { Markdown } from '../../shared/markdown/Markdown'
import { ResourceText } from '../../shared/panel/context'
import { Patch } from '../../shared/panel/Views'
import { PanelToggle, WorkArea } from '../../shared/panel/WorkArea'
import { client, explain } from '../../state/client'
import styles from './Workbench.module.css'

const results = {
  passed: '通过',
  failed: '未通过',
  unavailable: '未运行',
  empty: '无有效测试',
  timeout: '超时',
  cancelled: '已取消',
}
const decisions = { pending: '待审查', accepted: '已接受', returned: '已退回', discarded: '已丢弃' }
const states = { base: '与基线一致', candidate: '与候选一致', conflict: '存在冲突', unavailable: '无法访问' }
const receipts: Record<string, string> = {
  succeeded: '已写入',
  unknown: '待核对',
  reviewed: '已人工核对',
  failed: '失败',
  notExecuted: '未执行',
  rejected: '已拒绝',
  dispatchCommitted: '待回执',
  voided: '已失效',
}
type Props = {
  taskId: string
  revision: number
  binding?: Repository
  persistent: boolean
  refresh: () => void
}
type Data = Awaited<ReturnType<typeof client.readTask>>
export function Review({ taskId, revision, binding, persistent, refresh }: Props) {
  const { message } = App.useApp()
  const [data, setData] = useState<Data>()
  const [error, setError] = useState('')
  const [version, choose] = useState<string>()
  const [change, setChange] = useState<ChangeSet>()
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    if (revision === 0) return
    void client
      .readTask(taskId)
      .then((result) => {
        if (live) {
          setData(result)
          setError('')
        }
      })
      .catch((e) => {
        if (live) setError(explain(e))
      })
    return () => {
      live = false
    }
  }, [revision, taskId])
  const current = data?.detail.versions.at(-1)
  const shown = version ?? current?.changeId
  useEffect(() => {
    let live = true
    setChange(undefined)
    if (shown)
      void client
        .readChange(taskId, shown)
        .then((v) => {
          if (live) setChange(v)
        })
        .catch((e) => {
          if (live) void message.error(explain(e))
        })
    return () => {
      live = false
    }
  }, [shown, taskId, message])
  const entry = data?.entries.at(-1)
  if (error) return <p role="alert">{error}</p>
  if (!data || !entry || entry.run.agent?.spec.mode !== 'coding') return <p>读取任务…</p>
  const { run, task } = entry
  const spec = entry.run.agent.spec
  const { detail, entries } = data
  const { versions, decision, comparison } = detail
  const active = isActive(run.status)
  const bound = binding?.authorized && binding.bindingId === spec.bindingId
  const latest = shown === current?.changeId
  const writes = detail.receipts.filter((r) => r.changeId === current?.changeId)
  const unknown = writes.some((x) => ['unknown', 'dispatchCommitted'].includes(x.state))
  const applied = writes.some((x) => ['succeeded', 'reviewed'].includes(x.state))
  const confirmed = new Set(writes.filter((x) => x.state === 'succeeded').map((x) => x.index))
  const locked = !bound || active || busy || !latest || !!(shown && change?.changeId !== shown)
  const canReview = !unknown && !applied && decision !== 'discarded'
  const checks = detail.checks.filter((c) => c.changeId === (shown ?? null))
  const priorChecks = detail.checks.filter((c) => !c.changeId && !!shown)
  const state = unknown
    ? '写入待核对'
    : confirmed.size
      ? `已写入 ${confirmed.size} / ${current?.paths.length}`
      : applied
        ? '已人工核对，未自动验证'
        : '未写入原目录'
  const target = { taskId, fromRunId: run.runId }
  async function perform(f: () => Promise<unknown>) {
    setBusy(true)
    try {
      await f()
      choose(undefined)
    } catch (e) {
      void message.error(explain(e))
    } finally {
      setBusy(false)
      refresh()
    }
  }
  function review(value: Extract<WorkOperation, { type: 'reviewChange' }>['decision']) {
    if (current)
      void perform(() =>
        client.reviewChange({
          ...target,
          type: 'reviewChange',
          changeId: current.changeId,
          decision: value,
          reviewId: detail.reviewId,
          requestId: crypto.randomUUID(),
        }),
      )
  }
  function execute(type: 'applyChangeSet' | 'inspectChange' | 'reverseChange') {
    if (current)
      void perform(() =>
        client.runWork({ ...target, type, changeId: current.changeId, requestId: crypto.randomUUID() }),
      )
  }
  const latestCheck = checks.at(-1)
  const panels = [
    {
      key: 'changes',
      label: `变更 ${change?.files.length ?? 0}`,
      children:
        change && change.changeId === shown ? (
          <>
            <p className={styles.muted}>
              {latestCheck ? `最近检查 · ${results[latestCheck.result]}` : '此版本未运行检查'} · 相对任务基线
            </p>
            {change.files.map((file) => (
              <Patch
                key={file.path}
                file={file}
                onComment={
                  canReview && latest && bound && !active && detail.checkpoint && !current?.reverse
                    ? (path, line) =>
                        setFeedback((old) => `${old + (old ? '\n' : '') + path}:${line} `.slice(0, 1000))
                    : undefined
                }
              />
            ))}
          </>
        ) : (
          <p>暂无候选差异</p>
        ),
    },
    {
      key: 'checks',
      label: `检查 ${checks.length}`,
      children: (
        <>
          {checks.length ? (
            checks.map((c) => (
              <div className={styles.patch} key={c.digest + c.command + c.duration}>
                <h3>
                  {results[c.result]} · {c.tests} 项 · {c.duration} ms
                </h3>
                <small>
                  {c.environment} · {c.digest.slice(0, 12)} · 退出码 {c.exitCode ?? '无'}
                </small>
                <pre>
                  {c.command}
                  {'\n'}
                  <ResourceText text={c.log} />
                </pre>
              </div>
            ))
          ) : (
            <p>此版本未运行检查</p>
          )}
          {priorChecks.map((c, i) => (
            <details key={c.command + i}>
              <summary>
                基线 · {results[c.result]} · {c.command}
              </summary>
              <pre>
                <ResourceText text={c.log} />
              </pre>
            </details>
          ))}
        </>
      ),
    },
    {
      key: 'sources',
      label: `证据 ${detail.evidence.length}`,
      children: detail.evidence.length ? (
        detail.evidence.map((s, i) => (
          <details key={s.digest + s.start + i}>
            <summary>
              {s.path} · {s.start}–{s.end}
            </summary>
            <small>{s.digest.slice(0, 12)}</small>
            <pre>{s.text}</pre>
          </details>
        ))
      ) : (
        <p>等待可核对的源码片段</p>
      ),
    },
    {
      key: 'disk',
      label: '写入',
      children: (
        <>
          {detail.receipts
            .filter((r) => r.changeId === shown)
            .map((r) => (
              <p key={r.callId}>
                {change?.files[r.index]?.path} · {receipts[r.state] ?? r.state}
              </p>
            ))}
          {latest &&
            comparison.map((f) => (
              <details key={f.path}>
                <summary>
                  {f.path} · {states[f.state]}
                </summary>
                <pre>{f.text ?? states[f.state]}</pre>
              </details>
            ))}
          <small>磁盘比较为最近一次核对的快照。回执独立于运行终态。</small>
        </>
      ),
    },
  ]
  const slots = Object.fromEntries(panels.map((p) => [p.key, { title: p.label, view: p.children }]))
  return (
    <WorkArea
      scope={`coding:${taskId}`}
      binding={bound ? binding : undefined}
      projectId={binding?.projectId}
      turns={entries}
      slots={slots}
    >
      <div className={styles.progress}>
        <small>
          {spec.intent === 'edit' ? '修改' : spec.intent === 'review' ? '审查' : '分析'} ·{' '}
          {entries[0]?.run.model?.name} ·{' '}
          {active
            ? '运行中'
            : run.status === 'completed'
              ? '运行已结束'
              : run.status === 'cancelled'
                ? '已取消'
                : run.status === 'interrupted'
                  ? '中断'
                  : '失败'}
        </small>
        <div className={styles.line}>
          <h2>{task.input}</h2>
          <PanelToggle />
        </div>
        {current && (
          <Select
            className={styles.version}
            aria-label="候选版本"
            value={shown}
            onChange={choose}
            options={versions
              .map((v, i) => ({
                label:
                  'v' +
                  (i + 1) +
                  ' · ' +
                  v.paths.length +
                  ' 个文件' +
                  (v === current ? ' · 最新' : ' · 历史'),
                value: v.changeId,
              }))
              .reverse()}
          />
        )}

        {spec.acceptance && <p>验收要求 · {spec.acceptance}（需人工确认）</p>}
        {!bound && <p>此任务的原始目录未授权或绑定已变更。</p>}
        {entries.map(({ run: r }) => (
          <div className={styles.run} key={r.runId}>
            <AgentTimeline run={r} />
            {r.agent?.spec.mode === 'coding' && r.agent.spec.feedback && (
              <p>补充要求 · {r.agent.spec.feedback}</p>
            )}
            {r.text && (
              <>
                <small>{r.model ? '模型说明 · 请以右侧证据为准' : '操作结果'}</small>
                <Markdown text={r.text} streaming={false} />
              </>
            )}
          </div>
        ))}
        {active && (
          <Button danger onClick={() => void perform(() => client.cancel(run.runId))}>
            停止任务
          </Button>
        )}
        {current && (
          <div className={styles.summary}>
            <strong>
              {current.reverse ? '反向差异' : '最新候选'} v{versions.length} · {decisions[decision]}
            </strong>
            <span>{state}</span>
            {!persistent && <small>当前仅预览。在设置 → 通用中启用本机保留，重启后新建任务即可写回。</small>}
          </div>
        )}
        {current && !active && bound && latest && (
          <div className={styles.line}>
            {canReview && decision !== 'accepted' && (
              <Button type="primary" disabled={locked} onClick={() => review('accepted')}>
                接受此版本
              </Button>
            )}
            {canReview && decision === 'accepted' && persistent && (
              <Button type="primary" disabled={locked} onClick={() => execute('applyChangeSet')}>
                核对并应用
              </Button>
            )}
            {canReview && decision !== 'returned' && (
              <Button disabled={locked} onClick={() => review('returned')}>
                退回修改
              </Button>
            )}
            {canReview && (
              <Popconfirm
                title="丢弃后此任务不能再写入，保留历史记录。"
                onConfirm={() => review('discarded')}
              >
                <Button disabled={locked}>丢弃候选</Button>
              </Popconfirm>
            )}
            <Button disabled={locked} onClick={() => execute('inspectChange')}>
              核对磁盘
            </Button>
            {!unknown && confirmed.size > 0 && !current.reverse && (
              <Button disabled={locked} onClick={() => execute('reverseChange')}>
                生成反向差异
              </Button>
            )}
          </div>
        )}
        {canReview && latest && bound && !active && detail.checkpoint && !current?.reverse && (
          <div className={styles.line}>
            <Input.TextArea
              aria-label="补充要求"
              maxLength={1000}
              placeholder="基于已保存的步骤继续…"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
            />
            <Button
              disabled={locked}
              onClick={() =>
                void perform(async () => {
                  await client.runWork({
                    ...target,
                    type: 'continueTask',
                    changeId: current?.changeId ?? null,
                    feedback,
                    requestId: crypto.randomUUID(),
                  })
                  setFeedback('')
                })
              }
            >
              从检查点继续
            </Button>
          </div>
        )}
      </div>
    </WorkArea>
  )
}
