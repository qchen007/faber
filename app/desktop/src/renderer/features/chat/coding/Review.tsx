import { MoreOutlined } from '@ant-design/icons'
import { createPatch } from '@faber/artifacts'
import { type ChangeSet, type Entry, isActive, type Repository, type WorkOperation } from '@faber/sdk'
import { App, Button, Dropdown, Select } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { checkLabels as results } from '../../../shared/execution/projection'
import { ResourceText, usePanel } from '../../../shared/panel/context'
import { Patch } from '../../../shared/panel/Views'
import { client, explain } from '../../../state/client'
import type { FollowUp } from '../../../state/submission'
import styles from './Review.module.css'

const decisions = { pending: '待审查', accepted: '已接受', returned: '已退回', discarded: '已丢弃' }
const states = { base: '与基线一致', candidate: '与候选一致', conflict: '存在冲突', unavailable: '无法访问' }

function ChangePreview({ file }: { file: ChangeSet['files'][number] }) {
  const lines = useMemo(() => {
    const patch = createPatch(file.path, file.before ?? '', file.after ?? '', '', '', {
      context: 0,
      timeout: 35,
      maxEditLength: 3000,
    })
    return (
      patch
        ?.split('\n')
        .slice(4)
        .filter((line) => /^[+-]/.test(line)) ?? []
    )
  }, [file])
  const added = lines.filter((line) => line.startsWith('+')).length
  if (!lines.length) return <small>{file.path}</small>
  return (
    <details className={styles.preview} open={lines.length <= 4}>
      <summary>
        {file.path} <span>+{added}</span> <span>−{lines.length - added}</span>
      </summary>
      <pre>
        {lines.slice(0, 6).map((line, i) => (
          <span key={i + line.slice(0, 4)} data-change={line[0]}>
            {line.length > 180 ? `${line.slice(0, 180)}…` : line}
          </span>
        ))}
      </pre>
      {lines.length > 6 && <small>另有 {lines.length - 6} 行，请查看完整变更</small>}
    </details>
  )
}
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

export type Checkpoint = FollowUp & {
  title: string
  version: number
}

type Props = {
  turns: Entry[]
  binding?: Repository
  readOnly: boolean
  persistent: boolean
  refresh: () => void
  onContinue: (checkpoint: Checkpoint, reference?: string) => void
}
type Data = Awaited<ReturnType<typeof client.readTask>>
export interface Review {
  taskId?: string
  checks?: Data['detail']['checks']
  pick(id: string, changeId?: string): void
  card?: React.ReactNode
  loading?: boolean
  slots?: Record<string, { title: string; view: React.ReactNode }>
  checkpoint?: Checkpoint
  suggest?: boolean
}

export function useReview({ turns, binding, readOnly, persistent, refresh, onContinue }: Props): Review {
  const { message, modal } = App.useApp()
  const [selection, select] = useState<{ taskId: string; latest?: string }>()
  const coding = turns.filter(({ run }) => run.agent?.spec.mode === 'coding')
  const latestRun = coding.at(-1)?.run.runId
  const selected =
    selection && selection.latest === latestRun
      ? coding.findLast((e) => e.task.taskId === selection.taskId)
      : undefined
  const entry = selected ?? coding.at(-1)
  const taskId = entry?.task.taskId
  const [revision, reload] = useState(0)
  const [snapshot, setData] = useState<Data>()
  const [error, setError] = useState('')
  const [version, choose] = useState<{ taskId: string; id: string }>()
  const pick = (taskId: string, changeId?: string) => {
    select({ taskId, latest: latestRun })
    choose(changeId ? { taskId, id: changeId } : undefined)
  }
  const [change, setChange] = useState<ChangeSet>()
  const [busy, setBusy] = useState(false)
  const running = entry && isActive(entry.run.status)
  const cursor = coding
    .filter((e) => e.task.taskId === taskId)
    .map((e) => `${e.run.runId}:${e.run.sequence}:${revision}`)
    .join(',')
  useEffect(() => {
    let live = true
    setError('')
    if (!taskId || !cursor) {
      setData(undefined)
      return
    }
    // Coalesce tool progress, but refresh immediately at the end of a run.
    const timer = setTimeout(
      () => {
        void client
          .readTask(taskId)
          .then((result) => {
            if (live) setData(result)
          })
          .catch((e) => {
            if (live) setError(explain(e))
          })
      },
      running ? 120 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [taskId, cursor, running])
  const loaded = snapshot?.entries.at(-1)?.run
  const data =
    loaded?.runId === entry?.run.runId && (running || loaded?.sequence === entry?.run.sequence)
      ? snapshot
      : undefined
  const current = data?.detail.versions.at(-1)
  const shown = (version && version.taskId === taskId ? version.id : undefined) ?? current?.changeId
  useEffect(() => {
    let live = true
    setChange(undefined)
    if (taskId && shown)
      void client
        .readChange(taskId, shown)
        .then((v) => {
          if (live) setChange(v)
        })
        .catch((e) => {
          if (live) setError(explain(e))
        })
    return () => {
      live = false
    }
  }, [taskId, shown])
  const common = { taskId, pick }
  if (!entry || !taskId || entry.run.agent?.spec.mode !== 'coding') return common
  if (error)
    return {
      ...common,
      card: (
        <p role="alert">
          {error}{' '}
          <Button
            onClick={() => {
              setData(undefined)
              reload((v) => v + 1)
            }}
          >
            重试读取
          </Button>
        </p>
      ),
    }
  if (!data) return { ...common, loading: true }
  const { run, task } = entry
  const spec = entry.run.agent.spec
  const { detail } = data
  const { versions, decision, comparison } = detail
  const bound = binding?.bindingId === spec.bindingId && binding.generation === spec.generation
  const latest = shown === current?.changeId
  const writes = detail.receipts.filter((r) => r.changeId === current?.changeId)
  const unknown = writes.some((x) => ['unknown', 'dispatchCommitted'].includes(x.state))
  const applied = writes.some((x) => ['succeeded', 'reviewed'].includes(x.state))
  const confirmed = new Set(writes.filter((x) => x.state === 'succeeded').map((x) => x.index))
  const locked =
    !bound ||
    turns.some((e) => isActive(e.run.status)) ||
    busy ||
    !latest ||
    !!(shown && change?.changeId !== shown)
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
      reload((v) => v + 1)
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
  const latestResults = new Map(checks.map((check) => [check.command, check]))
  const latestCheck = [...latestResults.values()].find((check) => check.result !== 'passed') ?? checks.at(-1)

  const checkpoint: Checkpoint | undefined =
    canReview &&
    latest &&
    bound &&
    !running &&
    detail.checkpoint &&
    detail.checkpoint.changeId === (current?.changeId ?? null) &&
    !current?.reverse
      ? {
          ...target,
          changeId: current?.changeId ?? null,
          title: task.input,
          version: versions.length,
        }
      : undefined
  const panels = [
    {
      key: 'changes',
      label: `变更 ${versions.find((v) => v.changeId === shown)?.paths.length ?? 0}`,
      children:
        change && change.changeId === shown ? (
          <>
            <p className={styles.muted}>
              {latestCheck ? `检查结果 · ${results[latestCheck.result]}` : '此版本未运行检查'} · 相对任务基线
            </p>
            {change.files.map((file) => (
              <Patch
                key={file.path}
                file={file}
                onComment={
                  checkpoint && !locked
                    ? (path, line) => onContinue(checkpoint, `${path}:${line}`)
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

  const slots = Object.fromEntries(
    panels.map((p) => [
      p.key,
      {
        title: p.label,
        view: (
          <div className={styles.content} key={taskId + shown}>
            <div className={styles.title}>{task.input}</div>
            {current && (
              <Select
                className={styles.version}
                aria-label="候选版本"
                value={shown}
                onChange={(id) => choose({ taskId, id })}
                options={versions
                  .map((v, i) => ({
                    label: `v${i + 1} · ${v.paths.length} 个文件 · ${v === current ? '最新' : '历史'}`,
                    value: v.changeId,
                  }))
                  .reverse()}
              />
            )}
            {p.children}
          </div>
        ),
      },
    ]),
  )
  if (
    spec.intent === 'auto' &&
    !run.agent?.tools &&
    !current &&
    !detail.evidence.length &&
    !detail.checks.length &&
    !checkpoint
  )
    return common
  const suggest = decision !== 'accepted' && !!checkpoint?.changeId && run.runId === turns.at(-1)?.run.runId
  const card = (
    <div className={current ? styles.card : styles.links}>
      {!bound && <small>目录绑定已变更。请在当前项目中创建新任务。</small>}
      {current && (
        <div className={styles.summary}>
          <strong>
            {current.reverse ? '反向差异' : '最新候选'} v{versions.length} · {decisions[decision]}
          </strong>
          <span>{current.paths.length} 个文件</span>
          <span>{state}</span>
          {!persistent && <small>当前仅预览。在设置 → 通用中启用本机保留，重启后新建任务即可写回。</small>}
        </div>
      )}
      {current && latest && change?.changeId === current.changeId && decision === 'pending' && !running && (
        <div>
          {change.files.slice(0, 3).map((file) => (
            <ChangePreview key={change.changeId + file.path} file={file} />
          ))}
          {change.files.length > 3 && <small>另有 {change.files.length - 3} 个文件</small>}
        </div>
      )}
      <ReviewLinks
        changes={!!current}
        result={latestCheck ? results[latestCheck.result] : undefined}
        checks={!!detail.checks.length}
        sources={!!detail.evidence.length}
        disk={!!detail.receipts.length || !!comparison.length}
      />
      {current && !latest && (
        <Button size="small" onClick={() => choose(undefined)}>
          返回最新候选
        </Button>
      )}
      {current && !running && bound && latest && (
        <div className={styles.line}>
          {canReview && !readOnly && decision !== 'accepted' && (
            <Button type="primary" disabled={locked} onClick={() => review('accepted')}>
              接受此版本
            </Button>
          )}
          {canReview && !readOnly && decision === 'accepted' && persistent && (
            <Button type="primary" disabled={locked} onClick={() => execute('applyChangeSet')}>
              核对并应用
            </Button>
          )}
          {canReview && decision !== 'returned' && (
            <Button disabled={locked} onClick={() => review('returned')}>
              退回修改
            </Button>
          )}
          {canReview ? (
            <Dropdown
              trigger={['click']}
              disabled={locked}
              menu={{
                items: [
                  { key: 'inspect', label: '核对磁盘', onClick: () => execute('inspectChange') },
                  {
                    key: 'discard',
                    label: '丢弃候选',
                    danger: true,
                    onClick: () =>
                      modal.confirm({
                        title: '丢弃候选？',
                        content: '历史记录会保留，此任务将无法继续或写入。',
                        okText: '丢弃',
                        okButtonProps: { danger: true },
                        cancelText: '取消',
                        onOk: () => review('discarded'),
                      }),
                  },
                ],
              }}
            >
              <Button type="text" icon={<MoreOutlined />} aria-label="更多变更操作" />
            </Dropdown>
          ) : (
            <Button disabled={locked} onClick={() => execute('inspectChange')}>
              核对磁盘
            </Button>
          )}
          {!readOnly && !unknown && confirmed.size > 0 && !current.reverse && (
            <Button disabled={locked} onClick={() => execute('reverseChange')}>
              生成反向差异
            </Button>
          )}
        </div>
      )}

      {checkpoint && (
        <div className={styles.line}>
          <Button type="link" size="small" disabled={locked} onClick={() => onContinue(checkpoint)}>
            从检查点继续
          </Button>
        </div>
      )}
    </div>
  )
  return {
    ...common,
    checks: detail.checks,
    slots,
    card,
    checkpoint,
    suggest,
  }
}

function ReviewLinks({
  changes,
  result,
  checks,
  sources,
  disk,
}: {
  changes: boolean
  result?: string
  checks: boolean
  sources: boolean
  disk: boolean
}) {
  const panel = usePanel()
  return (
    <div className={styles.line}>
      {changes && (
        <Button type="link" size="small" onClick={() => panel?.open({ kind: 'changes' })}>
          查看变更
        </Button>
      )}
      {(checks || changes) && (
        <Button
          type="link"
          size="small"
          aria-label="检查记录"
          onClick={() => panel?.open({ kind: 'checks' })}
        >
          {result ? `检查 · ${result}` : checks ? '检查记录' : '未运行检查'}
        </Button>
      )}
      {sources && (
        <Button type="link" size="small" onClick={() => panel?.open({ kind: 'sources' })}>
          源码证据
        </Button>
      )}
      {disk && (
        <Button type="link" size="small" onClick={() => panel?.open({ kind: 'disk' })}>
          写入回执
        </Button>
      )}
    </div>
  )
}
