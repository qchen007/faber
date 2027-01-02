import { type Entry, isActive, type RunEvent } from '@faber/sdk'

type Activity = NonNullable<RunEvent['activity']>
type Progress = NonNullable<RunEvent['progress']>
type Run = Entry['run']
type FileRef = { path: string; line?: number; lines?: { added: number; removed: number } | null }
type Item = {
  kind: Activity['kind'] | 'action' | 'issue'
  title: string
  files?: FileRef[]
  note?: string
  check?: Extract<Activity, { kind: 'check' }>
  changeId?: string
  tone?: 'success' | 'error'
}
export type Step = Item & { key: number }

export const checkLabels = {
  passed: '通过',
  failed: '未通过',
  unavailable: '未运行',
  empty: '无有效测试',
  timeout: '超时',
  cancelled: '已取消',
}

function describe(a: Activity): Item {
  const { kind } = a
  switch (kind) {
    case 'read':
      return {
        kind,
        title: '读取',
        files: [{ path: a.path, line: a.start }],
        note: a.start === a.end ? `第 ${a.start} 行` : `第 ${a.start}–${a.end} 行`,
      }
    case 'command':
      return {
        kind,
        title: '执行命令',
        tone: a.exitCode === 0 ? 'success' : 'error',
        note: `退出码 ${a.exitCode} · ${duration(a.duration)}`,
      }
    case 'change':
      return { kind, title: '已修改', files: a.files, changeId: a.changeId }
    case 'check':
      return {
        kind,
        title: '检查',
        files: [{ path: a.path }],
        check: a,
        tone: a.result === 'passed' ? 'success' : 'error',
        note: [checkLabels[a.result], a.tests && `${a.tests} 项`, duration(a.duration)]
          .filter(Boolean)
          .join(' · '),
      }
    case 'comparison': {
      const conflicts = a.files.filter((f) => f.state === 'conflict' || f.state === 'unavailable')
      return {
        kind,
        title: '核对磁盘',
        files: conflicts.length ? conflicts : a.files,
        note: conflicts.length ? `${conflicts.length} 个文件冲突或不可用` : '已核对',
        tone: conflicts.length ? 'error' : undefined,
      }
    }
    case 'diff':
      return { kind, title: '查看差异', files: a.matches, note: `${a.count} 个文件` }
    case 'list':
    case 'search': {
      const search = kind === 'search'
      const title = search ? (a.target ? `搜索“${a.target}”` : '搜索项目') : `浏览 ${a.target || '项目目录'}`
      const range = a.more || a.offset ? '本页 ' : ''
      const note = `${range}${a.count} ${search ? '条匹配' : '个文件'}`
      return { kind, title, note, files: search ? a.matches : undefined }
    }
  }
}

// Older journals have only public progress labels. Use completed actions, never gate requests as evidence.
function fromProgress(p: Progress): Item | undefined {
  const d = p.detail
  if (p.approvalId || p.phase === 'closed') return
  if (/^(调用未完成 · |审批被拒绝|操作不在允许范围|操作或授权范围已变化|无法执行 · )/.test(d))
    return { kind: 'issue', title: d, tone: 'error' }
  const read = /^读取 (.+) · (\d+)–(\d+)$/.exec(d)
  if (read?.[1])
    return describe({ kind: 'read', path: read[1], start: Number(read[2]), end: Number(read[3]) })
  const check = /^检查 (.+) · (\w+)$/.exec(d)
  if (check?.[1] && check[2] && Object.hasOwn(checkLabels, check[2])) {
    const result = check[2] as keyof typeof checkLabels
    return {
      kind: 'check',
      title: '检查',
      files: [{ path: check[1] }],
      note: checkLabels[result],
      tone: result === 'passed' ? 'success' : 'error',
    }
  }
  if (!d.startsWith('已完成 · ')) return
  const action = d.slice('已完成 · '.length)
  switch (action) {
    case '工作区 · list':
      return { kind: 'list', title: '浏览项目目录' }
    case '工作区 · search':
      return { kind: 'search', title: '搜索项目' }
    case '工作区 · inspectDiff':
      return { kind: 'diff', title: '查看差异' }
    case '导出指定版本到新文件？':
      return { kind: 'action', title: '已导出草稿' }
    case '运行 JavaScript 语法检查？':
      return { kind: 'action', title: '运行 JavaScript 语法检查' }
  }
  if (/^(使用资料 |允许修改已选文件 )/.test(action))
    return { kind: 'action', title: action.replace('允许修改已选文件', '已修改所选文件').replace(/？$/, '') }
}

export function projectSteps(events: RunEvent[]) {
  const steps: Step[] = []
  let previous: Progress | undefined
  for (const e of events) {
    const p = e.progress
    if (!p) continue
    if (p.approvalId) {
      previous = undefined
      continue
    }
    const item = e.activity ? describe(e.activity) : fromProgress(p)
    if (!item) continue
    const last = steps.at(-1)
    // Repeated snapshots and the preflight comparison do not describe additional work.
    if (
      previous &&
      (!e.activity || item.kind === 'comparison') &&
      previous.turn === p.turn &&
      (previous.callId === p.callId || item.kind === 'read') &&
      last?.kind === item.kind &&
      last.title === item.title &&
      last.note === item.note &&
      JSON.stringify(last.files) === JSON.stringify(item.files) &&
      item.kind !== 'check' &&
      item.kind !== 'change'
    )
      continue
    steps.push({ ...item, key: e.sequence })
    previous = p
  }
  return steps
}

const lookups = { search: '搜索代码', read: '读取文件', list: '查看目录' }
function family(step: Step) {
  return Object.hasOwn(lookups, step.kind) ? 'explore' : step.kind
}
const counted = (name: string, count: number) => (count > 1 ? `${name} ${count} 次` : name)

export function groupLabel(steps: Step[]) {
  const first = steps[0]
  if (!first) return ''
  if (family(first) === 'explore') {
    const counts = new Map<string, number>()
    for (const step of steps) {
      const name = lookups[step.kind as keyof typeof lookups]
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return Array.from(counts, ([name, count]) => counted(name, count)).join('，')
  }
  if (first.kind === 'command')
    return (
      counted('执行命令', steps.length) +
      ' · ' +
      (steps.every((s) => s.tone === 'success') ? '成功' : '有命令未成功')
    )
  if (first.kind === 'check') return `${counted('运行检查', steps.length)} · ${summarize(steps).text}`
  return summarize(steps).text
}

type Block =
  | { kind: 'message'; key: number; text: string }
  | { kind: 'reasoning'; key: number; turns: { turn: number; text: string }[] }
  | { kind: 'approval'; key: number; title: string }
  | { kind: 'tools'; key: number; family: string; steps: Step[] }

export function projectTimeline(events: RunEvent[], showReasoning = true) {
  const steps = projectSteps(events)
  const bySequence = new Map(steps.map((s) => [s.key, s]))
  const blocks: Block[] = []
  const approvals = new Map<string, string>()
  const overview: Step[] = []
  function append(step: Step) {
    const last = blocks.at(-1)
    const category = family(step)
    if (last?.kind === 'tools' && last.family === category) last.steps.push(step)
    else blocks.push({ kind: 'tools', key: step.key, family: category, steps: [step] })
  }
  for (const { sequence, modelOutput, progress } of events) {
    if (!progress) continue
    const { turn, approvalId, callId, detail } = progress
    const step = bySequence.get(sequence)
    // The initial project excerpts are gathered before inference. Show them with the first batch.
    if (turn === 0 && step?.kind === 'read') {
      overview.push(step)
      continue
    }
    if (modelOutput?.text) blocks.push({ kind: 'message', key: sequence, text: modelOutput.text })
    if (showReasoning && modelOutput?.reasoning?.trim()) {
      const entry = { turn, text: modelOutput.reasoning }
      const last = blocks.at(-1)
      if (last?.kind === 'reasoning') last.turns.push(entry)
      else blocks.push({ kind: 'reasoning', key: sequence, turns: [entry] })
    }
    if (overview.length && (step || modelOutput || approvalId)) {
      for (const item of overview) append(item)
      overview.length = 0
    }
    const pendingTitle = callId && approvals.get(callId)
    if (callId && approvalId && detail.startsWith('等待审批 · ')) {
      approvals.set(callId, detail.slice('等待审批 · '.length))
    } else if (callId && pendingTitle && detail.startsWith('已核准 · ')) {
      blocks.push({ kind: 'approval', key: sequence, title: pendingTitle })
      approvals.delete(callId)
    }
    if (step) append(step)
  }
  for (const item of overview) append(item)
  return { blocks, steps }
}

export function duration(ms: number) {
  if (ms < 1000) return `${Math.max(0, ms)} 毫秒`
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}

export function elapsed(events: RunEvent[], end?: number) {
  const start = events[0]
  if (!start) return
  const finished = events.find((e) => !isActive(e.status))
  const at = finished ? finished.updatedAt : end
  if (at !== undefined && at >= start.updatedAt) return duration(at - start.updatedAt)
}

const outcomes: Record<Exclude<Run['status'], 'queued' | 'running'>, string> = {
  completed: '已完成',
  failed: '执行失败',
  cancelled: '已取消',
  interrupted: '已中断',
}

export function timelineLabel(status: Run['status'], time?: string) {
  if (status === 'queued' || status === 'running') return
  return time ? `${outcomes[status]} · 用时 ${time}` : outcomes[status]
}

export function summarize(steps: Step[]) {
  const change = steps.findLast((s) => s.kind === 'change')
  const checks = new Map<string, Step>()
  for (const step of steps) {
    if (step.kind === 'check' && (!change || step.key > change.key))
      checks.set(step.files?.[0]?.path ?? String(step.key), step)
  }
  const failed = [...checks.values()].find((s) => s.tone === 'error')
  const paths = [
    ...new Set(steps.flatMap((s) => (s.kind === 'read' && s.files ? s.files.map((f) => f.path) : []))),
  ]
  const names = paths.map((p) => p.split('/').at(-1))
  const summary: string[] = []
  if (change)
    summary.push(
      change.files
        ? `${change.title} ${new Set(steps.flatMap((s) => (s.kind === 'change' ? (s.files?.map((f) => f.path) ?? []) : []))).size} 个文件`
        : change.title,
    )
  else if (paths.length) {
    const short = paths.length <= 2 && new Set(names).size === names.length && names.join('').length <= 42
    summary.push(short ? `已阅读 ${names.join(' 和 ')}` : `已阅读 ${paths.length} 个文件`)
  } else {
    const searches = steps.filter((s) => s.kind === 'search')
    if (searches[0]) summary.push(searches.length === 1 ? searches[0].title : `已搜索 ${searches.length} 次`)
    else if (steps.some((s) => s.kind === 'list')) summary.push('已浏览项目目录')
  }
  if (checks.size)
    summary.push(failed ? `检查${failed.check ? checkLabels[failed.check.result] : failed.note}` : '检查通过')
  else if (change && steps.some((s) => s.kind === 'check')) summary.push('修改后未复测')
  const last = steps.at(-1)
  if (!summary.length && last) {
    const sources = steps.filter((s) => s.title.startsWith('使用资料 '))
    if (sources.length) summary.push(`已使用 ${sources.length} 段资料`)
    else summary.push(steps.length === 1 ? last.title : `已执行 ${steps.length} 项操作`)
  }
  return { text: summary.join(' · '), failed }
}

export function currentAction(run: Run) {
  const a = run.agent
  if (!a || run.status === 'queued') return '等待执行'
  if (a.phase === 'paused') return '已暂停'
  if (a.approvalId) return a.detail.replace(/^等待审批 · /, '')
  const title = a.detail.replace(/^(执行|已核准) · /, '').replace(/？$/, '')
  if (a.spec.export) return '正在导出草稿'
  if (a.phase === 'verifying') return '正在核对结果'
  if (a.phase === 'generating') return a.tools ? '正在分析结果' : '正在生成回复'
  if (/^(读取|浏览|搜索|核对目标文件|写回 · |撤销 · |在独立副本运行检查|运行 JavaScript)/.test(title))
    return `正在${title}`
  if (!run.model) return '正在核对文件'
  return a.tools ? '正在分析结果' : '正在准备回复'
}
