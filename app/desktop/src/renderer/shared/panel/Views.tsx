import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CodeOutlined,
  DiffOutlined,
  ExportOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  ReadOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { createPatch } from '@faber/artifacts'
import type { ChangeSet, Entry } from '@faber/sdk'
import { App, Button, Input, Select } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { client, explain } from '../../state/client'
import { ResourceText, usePanel } from './context'
import styles from './Panel.module.css'
import { type Resource, resource, webAddress } from './resources'

export function StartPage({ projectId, review }: { projectId?: string; review: boolean }) {
  const current = usePanel()
  const [input, setInput] = useState('')
  const { message } = App.useApp()
  const [opening, setOpening] = useState(false)
  if (!current) return null
  const panel = current
  async function terminal() {
    if (!panel.target || !client.panel) return
    setOpening(true)
    try {
      const result = await client.panel({ type: 'terminal', target: panel.target })
      if (result.kind === 'error') void message.error(result.message)
    } catch {
      void message.error('无法启动系统终端。')
    } finally {
      setOpening(false)
    }
  }
  function submit() {
    const item = resource(input, '', panel.root)
    if (!item) return void message.error('请输入项目内相对路径或有效的 HTTP(S) 地址。')
    panel.open(item)
  }
  return (
    <div className={styles.start}>
      <h2>快速开始</h2>
      <Input.Search
        aria-label="打开文件或网址"
        placeholder="输入相对路径、文件名:行号或网址"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onSearch={submit}
      />
      <button
        className="plain"
        type="button"
        onClick={() => (panel.target ? panel.open({ kind: 'file', path: '' }) : void panel.choose())}
      >
        <FolderOpenOutlined /> {panel.target ? '项目文件' : '选择本地预览目录'}
        <small>文件树与只读预览</small>
      </button>
      <button className="plain" type="button" onClick={() => panel.open({ kind: 'log' })}>
        <ReadOutlined /> Agent 输出<small>查看执行记录</small>
      </button>
      {panel.target && (
        <button className="plain" type="button" disabled={opening} onClick={() => void terminal()}>
          <CodeOutlined />
          系统终端<small>在独立窗口中打开</small>
        </button>
      )}
      {projectId && (
        <button className="plain" type="button" onClick={() => panel.open({ kind: 'changes' })}>
          <DiffOutlined />
          项目变更<small>审阅候选修改</small>
        </button>
      )}
      {review && (
        <div>
          {(['checks', 'sources', 'disk'] as const).map((kind, i) => (
            <Button key={kind} type="text" onClick={() => panel.open({ kind })}>
              {['检查记录', '源码证据', '写入回执'][i]}
            </Button>
          ))}
        </div>
      )}
      <button className="plain" type="button" onClick={() => panel.open({ kind: 'web', url: '' })}>
        <GlobalOutlined />
        网页预览<small>输入 HTTP(S) 网址</small>
      </button>
      <p>本地预览不会将目录内容发送给模型。</p>
    </div>
  )
}

export function WebView({
  item,
  onNavigate,
}: {
  item: Extract<Resource, { kind: 'web' }>
  onNavigate: (pages: string[], at: number) => void
}) {
  const { url } = item
  const { message } = App.useApp()
  const pages = item.history ?? (url ? [url] : [])
  const at = item.position ?? pages.length - 1
  const [rev, setRev] = useState(0)
  const current = pages[at]
  const [address, setAddress] = useState(url)
  function go(i: number) {
    onNavigate(pages, i)
  }
  function visit() {
    const href = webAddress(address)
    if (!href) return void message.warning('请输入有效的 HTTP(S) 网址。')
    if (current === href) {
      setRev((v) => v + 1)
      return
    }
    const next = [...pages.slice(0, at + 1), href].slice(-50)
    onNavigate(next, next.length - 1)
  }
  return (
    <div className={styles.pane}>
      <div className={styles.bar}>
        <Button
          type="text"
          size="small"
          aria-label="后退"
          icon={<ArrowLeftOutlined />}
          disabled={at <= 0}
          onClick={() => go(at - 1)}
        />
        <Button
          type="text"
          size="small"
          aria-label="前进"
          icon={<ArrowRightOutlined />}
          disabled={at >= pages.length - 1}
          onClick={() => go(at + 1)}
        />
        <Button
          type="text"
          size="small"
          aria-label="刷新网页"
          icon={<ReloadOutlined />}
          disabled={!current}
          onClick={() => setRev(rev + 1)}
        />
        <Input
          aria-label="网址"
          placeholder="输入网址后回车"
          className={styles.address}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          onPressEnter={visit}
        />
        <Button
          size="small"
          type="text"
          icon={<ExportOutlined />}
          aria-label="在系统浏览器打开"
          disabled={!current || !client.openLink}
          onClick={() =>
            current && void client.openLink?.(current).catch(() => message.error('无法打开链接'))
          }
        />
      </div>
      {current ? (
        <iframe
          key={rev}
          referrerPolicy="no-referrer"
          className={styles.web}
          title="网页预览"
          sandbox="allow-scripts"
          src={current}
        />
      ) : (
        <div className={styles.info}>输入网址，或点击会话中的链接。</div>
      )}
      {current && (
        <div className={styles.info}>
          隔离预览 · 如网站限制嵌入，请使用右上角的系统浏览器。地址栏显示请求的地址。
        </div>
      )}
    </div>
  )
}

function LogEntry({ entry }: { entry: Entry }) {
  const { run } = entry
  const [lines, setLines] = useState<string[]>([])
  useEffect(() => {
    let live = true
    if (!run.sequence) return
    void client
      .events(run.runId, 0)
      .then((events) => {
        if (live)
          setLines(events.flatMap((e) => (e.progress?.detail ? [`${e.sequence}  ${e.progress.detail}`] : [])))
      })
      .catch(() => {
        if (live) setLines(['无法读取运行记录'])
      })
    return () => {
      live = false
    }
  }, [run.runId, run.sequence])
  return (
    <div>
      <strong>
        {new Date(run.updatedAt).toLocaleTimeString()} · {run.status}
      </strong>
      <pre>
        <ResourceText text={lines.join('\n') || run.text || '尚无输出'} />
      </pre>
    </div>
  )
}
export function LogView({ turns }: { turns: Entry[] }) {
  return (
    <div className={styles.log}>
      <h3>Agent 输出 · 只读</h3>
      {turns.length
        ? turns.slice(-30).map((entry) => <LogEntry key={entry.run.runId} entry={entry} />)
        : '暂无执行记录'}
    </div>
  )
}

export function Patch({
  file,
  onComment,
}: {
  file: ChangeSet['files'][number]
  onComment?: (path: string, line: number) => void
}) {
  const panel = usePanel()
  const patch = useMemo(
    () =>
      createPatch(file.path, file.before ?? '', file.after ?? '', '', '', {
        maxEditLength: 5000,
        timeout: 200,
        context: 3,
      }),
    [file],
  )
  let line = 0
  return (
    <div className={styles.patch}>
      <div className={styles.bar}>
        <b>
          {file.before === null ? '新增' : file.after === null ? '删除' : '修改'} · {file.path}
        </b>
        {panel?.target && file.before !== null && (
          <Button size="small" type="text" onClick={() => panel.open({ kind: 'file', path: file.path })}>
            查看磁盘文件
          </Button>
        )}
      </div>
      <small>
        {file.beforeHash?.slice(0, 12) ?? '无'} → {file.afterHash?.slice(0, 12) ?? '无'}
      </small>
      {patch ? (
        <pre>
          {patch
            .split('\n')
            .slice(4)
            .map((text, i) => {
              const start = /^@@ .*\+(\d+)/.exec(text)
              if (start) line = Number(start[1])
              const number = line
              const tracked = /^[+ ]/.test(text)
              if (tracked) line++
              return (
                <span key={i + text.slice(0, 5)} data-line={text[0]}>
                  {onComment && tracked && number > 0 ? (
                    <button
                      className="plain"
                      type="button"
                      title="引用此行到补充要求"
                      onClick={() => onComment(file.path, number)}
                    >
                      {number}
                    </button>
                  ) : null}
                  {text}
                  {'\n'}
                </span>
              )
            })}
        </pre>
      ) : (
        <p>差异过大，请拆分后审查。</p>
      )}
    </div>
  )
}

export function ProjectChanges({ projectId }: { projectId: string }) {
  const [tasks, setTasks] = useState<Entry[]>([])
  const [selected, select] = useState<string>()
  const [change, setChange] = useState<ChangeSet>()
  const [error, setError] = useState('')
  const [refresh, reload] = useState(0)
  useEffect(() => {
    let live = true
    if (refresh) setTasks([])
    setError('')
    setChange(undefined)
    void client
      .listTasks(projectId)
      .then(async (board) => {
        if (!live) return
        const entries = board.entries.filter(
          (e) =>
            e.run.agent?.spec.mode === 'coding' && e.run.agent.spec.bindingId === board.binding?.bindingId,
        )
        setTasks(entries)
        const entry = entries.find((e) => e.task.taskId === selected) ?? entries[0]
        if (!entry) return
        const { taskId } = entry.task
        const work = await client.readTask(taskId)
        const version = work.detail.versions.at(-1)
        if (!live || !version) return
        const result = await client.readChange(taskId, version.changeId)
        if (live) setChange(result)
      })
      .catch((e) => {
        if (live) setError(explain(e))
      })
    return () => {
      live = false
    }
  }, [projectId, selected, refresh])
  return (
    <div className={styles.document}>
      <div className={styles.bar}>
        <Select
          aria-label="查看项目任务变更"
          className={styles.address}
          placeholder="项目任务"
          value={tasks.find((e) => e.task.taskId === selected)?.task.taskId ?? tasks[0]?.task.taskId}
          options={tasks.map((e) => ({ value: e.task.taskId, label: e.task.input }))}
          onChange={select}
        />
        <Button
          type="text"
          aria-label="刷新变更"
          icon={<ReloadOutlined />}
          onClick={() => reload(refresh + 1)}
        />
      </div>
      <p className={styles.info}>项目编程任务 · 相对任务基线的最新候选。请在编程工作台审查和应用。</p>
      {error || change?.files.map((file) => <Patch key={file.path} file={file} />) || (
        <p>没有可显示的候选变更。</p>
      )}
    </div>
  )
}
