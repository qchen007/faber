import { BranchesOutlined, FolderOpenOutlined, PlusOutlined } from '@ant-design/icons'
import { type CodingOptions, type Entry, isActive, type ModelCatalog, type Project, usable } from '@faber/sdk'
import { App, Button, Input, Popconfirm, Segmented, Select } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { client, explain } from '../../state/client'
import { latestReader } from '../../state/latest'
import { Review } from './Review'
import styles from './Workbench.module.css'

type Props = {
  projects: Project[]
  projectId?: string
  catalog: ModelCatalog
  persistent: boolean
  select: (id: string) => void
  refresh: () => Promise<unknown>
  onModels: () => void
}
type Board = Awaited<ReturnType<typeof client.listTasks>>
const statuses = {
  running: '执行中',
  queued: '排队中',
  completed: '已结束',
  cancelled: '已取消',
  failed: '失败',
  interrupted: '已中断',
}
const modes: { label: string; value: CodingOptions['intent'] }[] = [
  { label: '分析', value: 'analyze' },
  { label: '修改', value: 'edit' },
  { label: '审查', value: 'review' },
]
function taskLabel({ run }: Entry) {
  if (run.agent?.outcome === 'unknown') return '待核对'
  if (run.agent?.approvalId) return '待审批'
  if (run.agent?.phase === 'paused') return '已暂停'
  return statuses[run.status]
}

export function Workbench(props: Props) {
  const id = props.projectId ?? props.projects[0]?.id
  return <BoardView {...props} key={id ?? 'new'} projectId={id} />
}
function BoardView({ projects, projectId, catalog, persistent, refresh, select, onModels }: Props) {
  const { message } = App.useApp()
  const [reader] = useState(latestReader)
  const [board, setBoard] = useState<Board>()
  const [task, setTask] = useState<string | null>()
  const [input, setInput] = useState('')
  const [acceptance, setAcceptance] = useState('')
  const [intent, setIntent] = useState<CodingOptions['intent']>('analyze')
  const [choice, setChoice] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [revision, update] = useState(0)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    if (!projectId) return
    void reader.read(
      () => client.listTasks(projectId),
      (result) => {
        setBoard(result)
        setError('')
        update((v) => v + 1)
      },
      (e) => setError(explain(e)),
    )
  }, [reader, projectId])
  useEffect(() => {
    load()
    let waiting: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = client.subscribe?.(() => {
      if (!waiting)
        waiting = setTimeout(() => {
          waiting = undefined
          load()
        }, 120)
    })
    const timer = setInterval(load, 8000)
    return () => {
      reader.invalidate()
      clearTimeout(waiting)
      clearInterval(timer)
      unsubscribe?.()
    }
  }, [load, reader])
  const binding = board?.binding
  const active = board?.entries.some((e) => isActive(e.run.status))
  const selected = task === undefined ? board?.entries[0]?.task.taskId : task
  const models = catalog.connections.flatMap((c) =>
    c.models
      .filter((m) => usable(c, m) && c.protocol === 'chat' && m.capabilities.tools)
      .map((m) => ({ label: `${c.name} / ${m.displayName}`, value: m.id })),
  )
  const modelId = models.find((m) => m.value === (choice ?? catalog.defaultId))?.value ?? models[0]?.value
  async function perform(run: () => Promise<void>) {
    setBusy(true)
    try {
      await run()
    } catch (e) {
      void message.error(explain(e))
    } finally {
      setBusy(false)
      load()
    }
  }
  async function open(id: string) {
    const result = await client.pickWorkspace(id)
    if (!result) return
    await refresh()
    select(id)
    setTask(result.entries[0]?.task.taskId ?? null)
  }
  async function start() {
    if (!binding?.authorized || !modelId || !input.trim()) return
    const result = await client.start(input.trim(), crypto.randomUUID(), crypto.randomUUID(), {
      mode: 'coding',
      intent,
      acceptance,
      modelId,
      bindingId: binding.bindingId,
      generation: binding.generation,
    })
    setInput('')
    setAcceptance('')
    setTask(result.task.taskId)
  }
  return (
    <section className={styles.bench} aria-label="编程工作台">
      <div className={styles.toolbar}>
        <h1>编程工作台</h1>
        {projects.length > 0 && (
          <Select
            aria-label="工作台项目"
            className={styles.project}
            value={projectId}
            options={projects.map((p) => ({ label: p.name, value: p.id }))}
            onChange={select}
          />
        )}
        <Button
          icon={<FolderOpenOutlined aria-hidden />}
          type={binding?.authorized ? 'default' : 'primary'}
          disabled={active || busy}
          onClick={() => void perform(() => open(projectId ?? crypto.randomUUID()))}
        >
          {binding?.authorized ? '更换目录' : binding ? '重新授权目录' : '打开文件夹'}
        </Button>
        {projectId && (
          <Button
            type="text"
            disabled={busy || active}
            onClick={() => void perform(() => open(crypto.randomUUID()))}
          >
            打开为新项目
          </Button>
        )}
        {binding && (
          <Popconfirm
            title="解除目录绑定？"
            description="旧任务保留，重新绑定后无法继续旧任务。"
            onConfirm={() =>
              perform(async () => {
                await client.unbindWorkspace(binding.bindingId, binding.generation)
              })
            }
          >
            <Button type="text" disabled={active || busy}>
              解除绑定
            </Button>
          </Popconfirm>
        )}
      </div>
      <div className={styles.meta}>
        {binding && (
          <>
            <span>
              <BranchesOutlined /> {binding.branch}
            </span>
            <span>{binding.root ?? binding.name}</span>
            <b>{binding.authorized ? '仅本地 · 读取与外发另行审批' : '需重新授权'}</b>
          </>
        )}
        <span>{persistent ? '本机保留记录 · 代码片段加密' : '临时模式 · 退出清空 · 仅预览'}</span>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={styles.layout}>
        <nav className={styles.tasks} aria-label="编程任务">
          <Button
            block
            icon={<PlusOutlined aria-hidden />}
            disabled={!binding?.authorized}
            onClick={() => setTask(null)}
          >
            新建任务
          </Button>
          {board?.entries.map((e) => (
            <button
              type="button"
              className="plain"
              key={e.task.taskId}
              aria-current={selected === e.task.taskId ? 'page' : undefined}
              onClick={() => setTask(e.task.taskId)}
            >
              <span>{e.task.input}</span>
              <small>
                {taskLabel(e)} · {new Date(e.run.updatedAt).toLocaleTimeString()}
              </small>
            </button>
          ))}
        </nav>
        {selected ? (
          <Review
            key={selected}
            taskId={selected}
            revision={revision}
            binding={binding}
            persistent={persistent}
            refresh={load}
          />
        ) : (
          <div className={styles.draft}>
            <h2>{binding?.authorized ? '交代一项工作' : '从本地代码库开始'}</h2>
            <p className={styles.muted}>
              {binding?.authorized
                ? '分析和审查只读源码。修改会生成独立候选，写回仍需你逐项确认。'
                : '选择项目文件夹后，Faber 可以在授权范围内搜索、读取和生成候选修改。打开目录不会发送代码。'}
            </p>
            {binding?.authorized && (
              <>
                <Segmented aria-label="任务模式" value={intent} options={modes} onChange={setIntent} />
                <Input.TextArea
                  rows={5}
                  maxLength={4000}
                  aria-label="任务目标"
                  placeholder={intent === 'review' ? '指定审查范围和需要关注的风险' : '描述目标、范围与约束…'}
                  value={input}
                  disabled={busy}
                  onChange={(e) => setInput(e.target.value)}
                />
                <Input
                  aria-label="验收要求"
                  maxLength={800}
                  placeholder="验收要求（可选）"
                  value={acceptance}
                  disabled={busy}
                  onChange={(e) => setAcceptance(e.target.value)}
                />
                <div className={styles.line}>
                  {models.length ? (
                    <Select
                      className={styles.model}
                      aria-label="任务模型"
                      options={models}
                      value={modelId}
                      onChange={setChoice}
                    />
                  ) : (
                    <Button type="link" onClick={onModels}>
                      配置支持工具的 Chat Completions 模型
                    </Button>
                  )}
                  <Button
                    type="primary"
                    disabled={!input.trim() || !modelId || active || busy}
                    onClick={() => void perform(start)}
                  >
                    开始任务
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
