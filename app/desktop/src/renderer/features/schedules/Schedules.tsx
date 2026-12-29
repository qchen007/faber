import { useState } from 'react'
import { App, Button, Input, Modal, Select, Switch } from 'antd'
import { ClockCircleOutlined, DeleteOutlined, EditOutlined, PlayCircleOutlined, PlusOutlined } from '@ant-design/icons'
import type { Schedule } from '@faber/sdk'
import type { DesktopRuntime } from '../../state/use-runtime'

const days = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const frequencies = { daily: '每天', weekdays: '工作日', weekly: '每周' }

function ScheduleForm({ item, runtime, close }: {
  item: Schedule; runtime: DesktopRuntime; close(): void
}) {
  const [rule, setRule] = useState(item)
  const [saving, setSaving] = useState(false)
  const [kind, setKind] = useState(() => runtime.commands.find(c =>
    item.command === c.name || item.command.startsWith(c.name + ' '))?.name ?? '/version')
  const [argument, setArgument] = useState(item.command.slice(kind.length).trim())
  const needsName = kind.endsWith(' create')
  const edit = runtime.workspace.schedules.some(s => s.id === rule.id)
  function patch(value: Partial<Schedule>) { setRule(previous => ({ ...previous, ...value })) }
  async function save() {
    setSaving(true)
    const command = needsName ? kind + ' ' + argument.trim() : kind
    const result = await runtime.sync({ type: 'saveSchedule', schedule: { ...rule, command } })
    setSaving(false)
    if (result) close()
  }
  return <Modal open title={edit ? '编辑定时任务' : '新建定时任务'} onCancel={close}
    confirmLoading={saving} onOk={save} okText="保存计划" cancelText="取消"
    okButtonProps={{ disabled: !rule.name.trim() || !rule.time || (needsName && !argument.trim()) }}>
    <div className="schedule-form">
      <label>任务名称<Input autoFocus maxLength={100} placeholder="给任务起个名字" value={rule.name}
        onChange={e => patch({ name: e.target.value })} /></label>
      <label>执行命令<Select aria-label="执行命令" value={kind} onChange={setKind}
        options={runtime.commands.map(c => ({ value: c.name, label: c.description + '  ' + c.name }))} /></label>
      {needsName && <label>草稿名称<Input value={argument} maxLength={64} onChange={e => setArgument(e.target.value)} /></label>}
      <div className="form-line">
        <label>重复<Select aria-label="重复" value={rule.frequency} onChange={frequency => patch({ frequency })}
          options={Object.entries(frequencies).map(([value, label]) => ({ value, label }))} /></label>
        {rule.frequency === 'weekly' && <label>日期<Select aria-label="日期" value={rule.weekday}
          options={days.map((label, value) => ({ label, value }))} onChange={weekday => patch({ weekday })} /></label>}
        <label>执行时间<Input type="time" value={rule.time} onChange={e => patch({ time: e.target.value })} /></label>
      </div>
      <label>关联项目<Select aria-label="关联项目" value={rule.projectId ?? ''} onChange={value => patch({ projectId: value || null })}
        options={[{ value: '', label: '无项目' }, ...runtime.workspace.projects.map(p => ({ value: p.id, label: p.name }))]} /></label>
      <p className="quiet">按本机时间执行。工作日指周一至周五。关闭应用后不执行，错过的计划不会补跑。</p>
    </div>
  </Modal>
}

export function Schedules({ runtime, openChat }: { runtime: DesktopRuntime; openChat(id: string): void }) {
  const { modal, message } = App.useApp()
  const [editing, setEditing] = useState<Schedule>()
  const { schedules, projects } = runtime.workspace
  function create() {
    setEditing({ id: crypto.randomUUID(), name: '', projectId: null, frequency: 'daily', time: '09:00',
      weekday: 1, command: '/version', enabled: true })
  }

  return <section className="feature-page">
    <div className="page-title">
      <h1>定时任务</h1>
      <Button type="primary" disabled={!runtime.ready} icon={<PlusOutlined />} onClick={create}>新建定时任务</Button>
    </div>
    <p className="quiet">应用运行时，按本机时间执行本地命令。{!runtime.persistent && '当前为临时会话，退出后计划和记录会清空。'}</p>
    {!schedules.length && <div className="schedule-empty">
      <ClockCircleOutlined /><h2>还没有定时任务</h2><p>选择一个本地命令，设置重复周期和执行时间。</p>
    </div>}
    {schedules.map(item => {
      const project = projects.find(p => p.id === item.projectId)
      return <section className="schedule-card" key={item.id}>
        <div className="card-heading">
          <strong>{item.name}</strong>
          <small>{item.enabled ? '已启用' : '已暂停'}</small>
          <Switch aria-label={'启用 ' + item.name} checked={item.enabled}
            onChange={enabled => void runtime.sync({ type: 'saveSchedule', schedule: { ...item, enabled } })} />
        </div>
        <p>{item.frequency === 'weekly' ? '每' + days[item.weekday] : frequencies[item.frequency]} {item.time}
          {project && ' · ' + project.name}</p>
        <code>{item.command}</code>
        <div className="card-actions">
          <Button size="small" icon={<PlayCircleOutlined />} disabled={!runtime.ready || runtime.pending || !!runtime.uncertain}
            onClick={async () => {
              if (await runtime.send(item.command, item.id)) void message.success('已提交，可在运行记录查看结果')
            }}>立即执行</Button>
          <Button size="small" type="text" onClick={() => openChat(item.id)}>运行记录</Button>
          <Button size="small" type="text" aria-label="编辑定时任务" icon={<EditOutlined />} onClick={() => setEditing(item)} />
          <Button size="small" type="text" aria-label="删除定时任务" icon={<DeleteOutlined />} onClick={() => modal.confirm({
            title: '删除定时任务？', content: '后续不会再触发。已有记录和草稿会作为普通聊天保留。',
            okText: '删除', okButtonProps: { danger: true }, cancelText: '取消',
            onOk: () => runtime.sync({ type: 'removeSchedule', id: item.id }),
          })} />
        </div>
      </section>
    })}
    {editing && <ScheduleForm item={editing} runtime={runtime} close={() => setEditing(undefined)} />}
  </section>
}
