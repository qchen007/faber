import type { RunEvent } from '@faber/sdk'

const names = {
  planning: '规划任务',
  preparing: '准备输入',
  generating: '模型请求',
  classifying: '处理响应',
  tools: '工具调用',
  joining: '汇总结果',
  verifying: '核对结果',
  paused: '暂停',
  closed: '完成',
}
type Group = {
  key: number
  title: string
  turn: number
  records: { sequence: number; detail: string }[]
}

// A run publishes a safe status snapshot, not tool arguments or model reasoning.
export function projectSteps(events: RunEvent[]) {
  const groups: Group[] = []
  for (const e of events) {
    const p = e.progress
    if (!p?.detail) continue
    const title = p.approvalId ? '权限审批' : names[p.phase]
    const last = groups.at(-1)
    const record = { sequence: e.sequence, detail: p.detail }
    if (last && last.title === title && last.turn === p.turn && !p.approvalId) {
      if (last.records.at(-1)?.detail !== p.detail) last.records.push(record)
    } else groups.push({ key: e.sequence, title, turn: p.turn, records: [record] })
  }
  return groups
}
