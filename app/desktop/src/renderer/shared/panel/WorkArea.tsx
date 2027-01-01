import {
  CloseOutlined,
  CodeOutlined,
  CompassOutlined,
  CompressOutlined,
  DiffOutlined,
  DownOutlined,
  ExpandOutlined,
  FileOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  LayoutOutlined,
  PlusOutlined,
  PushpinOutlined,
} from '@ant-design/icons'
import type { Entry, PanelTarget, Repository } from '@faber/sdk'
import { App, Button, Dropdown } from 'antd'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { client } from '../../state/client'
import { PanelContext, usePanel } from './context'
import { Explorer, FileView } from './FileView'
import styles from './Panel.module.css'
import {
  identity,
  initialLayout,
  type Layout,
  navigateWeb,
  openResource,
  type Resource,
  removeResource,
} from './resources'
import { LogView, ProjectChanges, StartPage, WebView } from './Views'

type Slot = { title: string; view: ReactNode }
type Slots = Partial<Record<'changes' | 'checks' | 'sources' | 'disk', Slot>>
interface Scope {
  layout: Layout
  local?: PanelTarget
}
const Cache = createContext<Map<string, Scope> | undefined>(undefined)
export function PanelCache({ children }: { children: ReactNode }) {
  const [sessions] = useState(() => new Map<string, Scope>())
  return <Cache value={sessions}>{children}</Cache>
}
export function PanelToggle() {
  const panel = usePanel()
  if (!panel) return null
  const label = panel.visible ? '收起工作面板' : '打开工作面板'
  return (
    <Button
      type="text"
      aria-pressed={panel.visible}
      icon={<LayoutOutlined />}
      aria-label={label}
      title={label}
      onClick={panel.toggle}
    />
  )
}
interface Props {
  scope: string
  children: ReactNode
  projectId?: string
  binding?: Repository
  turns: Entry[]
  slots?: Slots
}
function title(item: Resource, slots?: Slots) {
  switch (item.kind) {
    case 'home':
      return '快速开始'
    case 'web':
      return item.url ? new URL(item.url).host : '网页预览'
    case 'file':
      return item.path.split('/').at(-1) || '项目文件'
    case 'log':
      return 'Agent 输出'
    default:
      return slots?.[item.kind]?.title ?? '变更'
  }
}
function icon(item: Resource) {
  switch (item.kind) {
    case 'home':
      return <CompassOutlined />
    case 'file':
      return <FileOutlined />
    case 'log':
      return <CodeOutlined />
    case 'web':
      return <GlobalOutlined />
    default:
      return <DiffOutlined />
  }
}
export function WorkArea({ scope, ...props }: Props) {
  return <Split key={scope} scope={scope} {...props} />
}
function Split({ scope, children, projectId, binding, turns, slots }: Props) {
  const cache = useContext(Cache)
  const [layout, set] = useState<Layout>(() => {
    const saved = cache?.get(scope)
    if (saved) return saved.layout
    const first = initialLayout()
    if (!slots) return first
    const tabs = (['changes', 'checks', 'sources', 'disk'] as const).map((kind) => ({
      id: kind,
      item: { kind },
      temporary: false,
    }))
    return { ...first, tabs, active: 'changes', visible: true, width: 55 }
  })
  const [local, setLocal] = useState<PanelTarget | undefined>(() => cache?.get(scope)?.local)
  const [wide, maximize] = useState(false)
  const { message } = App.useApp()
  const area = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const moving = useRef('')
  const { bindingId, generation, authorized, root } = binding ?? {}
  const target = useMemo<PanelTarget | undefined>(
    () =>
      local ??
      (authorized && bindingId && projectId && generation
        ? { kind: 'project', bindingId, projectId, generation }
        : undefined),
    [local, projectId, bindingId, generation, authorized],
  )
  const active = layout.tabs.find((t) => t.id === layout.active)
  const file = active?.item.kind === 'file' ? active.item : undefined
  const open = (item: Resource, temp = false) => {
    const width = area.current?.clientWidth ?? 0
    const narrow = (wide || width <= 670 ? width : width * (layout.width / 100)) < 590
    set((prev) => {
      const next = openResource(prev, item, temp)
      if (item.kind === 'file') {
        if (!item.path) next.tree = true
        else if (narrow) next.tree = false
      }
      return next
    })
  }
  const toggle = () => {
    maximize(false)
    set((prev) =>
      prev.tabs.length ? { ...prev, visible: !prev.visible } : openResource(prev, { kind: 'home' }),
    )
  }
  async function choose() {
    try {
      const result = await client.panel?.({ type: 'pick' })
      if (result?.kind === 'local') {
        setLocal({ kind: 'local', id: result.id })
        if (!file) open({ kind: 'file', path: '' })
      } else if (result?.kind !== 'cancelled') void message.error('目录不可用。')
    } catch {
      void message.error('无法选择目录。')
    }
  }
  const close = (id: string) => {
    if (layout.tabs.length === 1) maximize(false)
    set((prev) => removeResource(prev, id))
  }
  const select = (id: string) => set((prev) => ({ ...prev, active: id, visible: true }))
  const toggleTree = () => set((p) => ({ ...p, tree: !p.tree }))
  useEffect(() => {
    if (!cache) return
    if (!layout.tabs.length && !local) cache.delete(scope)
    else cache.set(scope, { layout, local })
  }, [cache, scope, layout, local])
  useEffect(() => {
    if (layout.active && layout.visible)
      bar.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [layout.active, layout.visible])
  function viewer(item: Resource) {
    switch (item.kind) {
      case 'home':
        return <StartPage projectId={projectId} review={!!slots} />
      case 'web':
        return (
          <WebView
            item={item}
            onNavigate={(pages, at) => set((prev) => navigateWeb(prev, identity(item), pages, at))}
          />
        )
      case 'log':
        return <LogView turns={turns} />
      case 'file':
        if (!target)
          return (
            <div className={styles.start}>
              <b>尚未授权本地目录</b>
              <Button onClick={choose}>选择本地预览目录</Button>
              <p>仅允许本机预览，不会将文件交给模型。</p>
            </div>
          )
        if (!item.path)
          return (
            <div className={styles.start}>
              <FolderOpenOutlined />
              <b>在文件树中选择文件</b>
              <Button onClick={toggleTree}>{layout.tree ? '收起文件树' : '展开文件树'}</Button>
            </div>
          )
        return (
          <FileView
            key={target.kind === 'project' ? target.bindingId : target.id}
            target={target}
            item={item}
            path={item.path}
            tree={layout.tree}
            toggle={toggleTree}
          />
        )
      default:
        if (slots?.[item.kind]) return <div className={styles.document}>{slots[item.kind]?.view}</div>
        if (projectId && item.kind === 'changes') return <ProjectChanges projectId={projectId} />
        return <p className={styles.info}>当前会话没有此类记录。</p>
    }
  }
  return (
    <PanelContext
      value={{ target, root: local ? undefined : root, open, choose, toggle, visible: layout.visible }}
    >
      <div className={styles.split} ref={area}>
        <div className={styles.conversation}>{children}</div>
        {layout.tabs.length > 0 && (
          <section
            className={styles.panel}
            aria-label="工作面板"
            hidden={!layout.visible}
            style={{ '--panel-width': `${layout.width}%` } as import('react').CSSProperties}
            data-full={wide || undefined}
          >
            <button
              type="button"
              className={styles.resize}
              aria-label="调整面板宽度"
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={(e) => {
                const rect = area.current?.getBoundingClientRect()
                if (rect && e.currentTarget.hasPointerCapture(e.pointerId))
                  set((p) => ({
                    ...p,
                    width: Math.max(32, Math.min(72, (100 * (rect.right - e.clientX)) / rect.width)),
                  }))
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                  set((p) => ({
                    ...p,
                    width: Math.min(72, Math.max(32, p.width + (e.key === 'ArrowLeft' ? 2 : -2))),
                  }))
              }}
            />
            <div className={styles.strip}>
              <div role="tablist" aria-label="工作标签" className={styles.tabs} ref={bar}>
                {layout.tabs.map(({ id, item, temporary }) => {
                  const label = title(item, slots)
                  return (
                    <div
                      key={id}
                      className={styles.tab}
                      data-active={id === layout.active || undefined}
                      data-temp={temporary || undefined}
                    >
                      <button
                        type="button"
                        role="tab"
                        draggable
                        onDragStart={() => {
                          moving.current = id
                        }}
                        onDragEnd={() => {
                          moving.current = ''
                        }}
                        onDragOver={(e) => {
                          if (moving.current) e.preventDefault()
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          const from = layout.tabs.findIndex((t) => t.id === moving.current),
                            to = layout.tabs.findIndex((t) => t.id === id)
                          if (from < 0 || from === to) return
                          const tabs = [...layout.tabs]
                          tabs.splice(to, 0, ...tabs.splice(from, 1))
                          set({ ...layout, tabs })
                        }}
                        aria-selected={id === layout.active}
                        aria-label={label}
                        title={item.kind === 'file' ? item.path : item.kind === 'web' ? item.url : label}
                        className="plain"
                        onClick={() => select(id)}
                        onDoubleClick={() => open(item)}
                      >
                        {icon(item)}
                        <span>{label}</span>
                      </button>
                      {temporary && (
                        <button
                          type="button"
                          className="plain"
                          aria-label="保留标签"
                          onClick={() => open(item)}
                        >
                          <PushpinOutlined />
                        </button>
                      )}
                      <button
                        type="button"
                        className="plain"
                        aria-label={`关闭 ${label}`}
                        onClick={() => close(id)}
                      >
                        <CloseOutlined />
                      </button>
                    </div>
                  )
                })}
              </div>
              <Button
                type="text"
                size="small"
                aria-label="新标签页"
                icon={<PlusOutlined />}
                onClick={() => open({ kind: 'home' })}
              />
              <Dropdown
                trigger={['click']}
                menu={{
                  items: layout.tabs.map((t) => ({
                    key: t.id,
                    label: t.item.kind === 'file' ? t.item.path || '项目文件' : title(t.item, slots),
                  })),
                  onClick: ({ key }) => select(key),
                  style: { maxWidth: '60vw', maxHeight: '55vh', overflow: 'auto' },
                }}
              >
                <Button type="text" size="small" aria-label="全部标签" icon={<DownOutlined />} />
              </Dropdown>
              <Button
                type="text"
                size="small"
                aria-label={wide ? '还原面板' : '最大化面板'}
                icon={wide ? <CompressOutlined /> : <ExpandOutlined />}
                onClick={() => maximize(!wide)}
              />
              <Button
                type="text"
                size="small"
                aria-label="关闭面板"
                icon={<LayoutOutlined />}
                onClick={toggle}
              />
            </div>
            <div className={styles.content}>
              {layout.tabs.map((t) => (
                <div
                  className={styles.pane}
                  key={t.id}
                  hidden={t.id !== layout.active}
                  role="tabpanel"
                  aria-label={title(t.item, slots)}
                >
                  {viewer(t.item)}
                </div>
              ))}
              {file && target && layout.tree && <Explorer path={file.path} target={target} />}
            </div>
          </section>
        )}
      </div>
    </PanelContext>
  )
}
