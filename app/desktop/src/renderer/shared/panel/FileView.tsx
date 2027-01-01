import {
  CopyOutlined,
  DownOutlined,
  FileOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  ReloadOutlined,
  RightOutlined,
  UnorderedListOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons'
import type { PanelResponse, PanelTarget } from '@faber/sdk'
import { App, Button, Input, Segmented, Spin } from 'antd'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import highlight from 'rehype-highlight'
import { client } from '../../state/client'
import { Markdown } from '../markdown/Markdown'
import { FileBase, usePanel } from './context'
import styles from './Panel.module.css'
import type { Resource } from './resources'

type RequestTarget = { target: PanelTarget; path: string }
function useLocal({ target, path }: RequestTarget, type: 'list' | 'read', refresh: number) {
  const [data, setData] = useState<{ refresh: number; result: PanelResponse }>()
  useEffect(() => {
    let live = true
    setData(undefined)
    const error = { kind: 'error', message: '文件读取失败，请检查文件和目录位置。' } as const
    void client.panel?.({ type, path, target }).then(
      (result) => {
        if (live) setData({ refresh, result })
      },
      () => {
        if (live) setData({ refresh, result: error })
      },
    )
    if (!client.panel) setData({ refresh, result: error })
    return () => {
      live = false
    }
  }, [target, path, type, refresh])
  return data?.refresh === refresh ? data.result : undefined
}

type DirectoryProps = RequestTarget & {
  depth: number
  selected: string
  refresh: number
  query: string
  expanded: Set<string>
  toggle: (path: string) => void
}
function Directory(props: DirectoryProps) {
  const { selected, depth, query, expanded, toggle } = props
  const panel = usePanel()
  const data = useLocal(props, 'list', props.refresh)
  if (!data) return <Spin size="small" />
  if (data.kind !== 'folder') return <p className={styles.info}>无法读取目录</p>
  const items = data.items.filter((i) => i.directory || i.path.toLowerCase().includes(query.toLowerCase()))
  return (
    <>
      {items.length === 0 && <small className={styles.info}>{query ? '没有匹配文件' : '空目录'}</small>}
      {items.map(({ path, directory }) => {
        const opened = expanded.has(path)
        const node = { kind: 'file' as const, path }
        return (
          <div key={path}>
            <button
              type="button"
              className={`plain ${styles.fileRow}`}
              title={path}
              aria-current={selected === path ? 'true' : undefined}
              aria-expanded={directory ? opened : undefined}
              style={{ paddingInlineStart: 6 + Math.min(depth, 7) * 12 }}
              onClick={(e) => (directory ? toggle(path) : panel?.open(node, !e.ctrlKey && !e.metaKey))}
              onDoubleClick={() => {
                if (!directory) panel?.open(node)
              }}
            >
              {directory ? (
                opened ? (
                  <>
                    <DownOutlined />
                    <FolderOpenOutlined />
                  </>
                ) : (
                  <>
                    <RightOutlined />
                    <FolderOutlined />
                  </>
                )
              ) : (
                <FileOutlined className={styles.fileIcon} />
              )}
              <span>{path.split('/').at(-1)}</span>
            </button>
            {directory && opened && <Directory {...props} path={path} depth={depth + 1} />}
          </div>
        )
      })}
    </>
  )
}

export function Explorer({ target, path }: { target: PanelTarget; path: string }) {
  const [expanded, setExpanded] = useState(new Set<string>())
  const [query, setQuery] = useState('')
  const [refresh, invalidate] = useState(0)
  useEffect(() => {
    const parts = path.split('/')
    setExpanded((prev) => {
      const next = new Set(prev)
      for (let i = 1; i < parts.length; i++) next.add(parts.slice(0, i).join('/'))
      return next
    })
    setQuery('')
  }, [path])
  return (
    <section aria-label="文件树" className={styles.tree}>
      <Input
        allowClear
        aria-label="筛选已展开目录"
        placeholder="筛选已展开目录…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className={styles.bar}>
        <b>项目文件</b>
        <Button type="text" size="small" onClick={() => setExpanded(new Set())}>
          折叠
        </Button>
        <Button
          size="small"
          type="text"
          aria-label="刷新文件树"
          icon={<ReloadOutlined />}
          onClick={() => invalidate(refresh + 1)}
        />
      </div>
      <Directory
        {...{ query, expanded, refresh, target }}
        path=""
        selected={path}
        depth={0}
        toggle={(dir) =>
          setExpanded((prev) => {
            const next = new Set(prev)
            if (next.has(dir)) next.delete(dir)
            else next.add(dir)
            return next
          })
        }
      />
    </section>
  )
}

const languages: Record<string, string> = {
  tsx: 'typescript',
  ts: 'typescript',
  jsx: 'javascript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  md: 'markdown',
  mdx: 'markdown',
  py: 'python',
  html: 'xml',
  sh: 'bash',
  rs: 'rust',
  yml: 'yaml',
}
function Source({ text, ext, line }: { text: string; ext: string; line?: number }) {
  const scroller = useRef<HTMLDivElement>(null)
  const count = text.split('\n').length
  const lang = languages[ext] ?? ext
  const formatted = text.length <= 100000 && /^[a-z0-9]+$/.test(lang)
  const fence = '`'.repeat(
    Math.max(3, 1 + Array.from(text.matchAll(/`+/g)).reduce((n, m) => Math.max(n, m[0].length), 0)),
  )
  const row = line && line <= count ? line : undefined
  useLayoutEffect(() => {
    if (!scroller.current || !row) return
    const area = scroller.current
    const height = parseFloat(getComputedStyle(area).lineHeight)
    area.scrollTop = (row - 1) * height - area.clientHeight / 3
  }, [row])
  return (
    <div ref={scroller} className={styles.source}>
      <div className={styles.gutter} aria-hidden>
        {Array.from({ length: Math.min(count, 100000) }, (_, i) => i + 1).join('\n')}
      </div>
      <div className={styles.body}>
        {row && <div className={styles.highlight} style={{ top: `${row - 1}lh` }} />}
        {formatted ? (
          <ReactMarkdown skipHtml rehypePlugins={[[highlight, { ignoreMissing: true }]]}>
            {`${fence + lang}\n${text}\n${fence}`}
          </ReactMarkdown>
        ) : (
          <pre>{text}</pre>
        )}
      </div>
    </div>
  )
}

type Props = RequestTarget & { item: Extract<Resource, { kind: 'file' }>; tree: boolean; toggle: () => void }
export function FileView({ item, target, path, tree, toggle }: Props) {
  const { message } = App.useApp()
  const [refresh, reload] = useState(0)
  const data = useLocal({ target, path }, 'read', refresh)
  const [zoom, setZoom] = useState<number>()
  const [raw, setRaw] = useState(!!item.source)
  useEffect(() => {
    if (item.source) setRaw(true)
  }, [item])
  const md = /\.mdx?$/i.test(path)
  const ext = path.split('.').at(-1)?.toLowerCase() ?? ''
  return (
    <div className={styles.pane}>
      <div className={styles.bar}>
        <span className={styles.path} title={path}>
          {path}
        </span>
        {md && (
          <Segmented
            size="small"
            aria-label="Markdown 视图"
            options={['预览', '源码']}
            value={raw ? '源码' : '预览'}
            onChange={(v) => setRaw(v === '源码')}
          />
        )}
        {data?.kind === 'text' && (
          <Button
            aria-label="复制文件内容"
            size="small"
            type="text"
            icon={<CopyOutlined />}
            onClick={() =>
              void navigator.clipboard.writeText(data.content).then(
                () => message.success('已复制'),
                () => message.error('复制失败'),
              )
            }
          />
        )}
        <Button
          aria-label="重新加载文件"
          type="text"
          size="small"
          icon={<ReloadOutlined />}
          onClick={() => reload(refresh + 1)}
        />
        <Button
          type="text"
          size="small"
          aria-label={tree ? '收起文件树' : '展开文件树'}
          aria-pressed={tree}
          icon={<UnorderedListOutlined />}
          onClick={toggle}
        />
      </div>
      {!data ? (
        <Spin />
      ) : data.kind === 'error' ? (
        <p role="alert" className={styles.info}>
          {data.message}
        </p>
      ) : data.kind === 'image' ? (
        <>
          <div className={styles.image}>
            <img
              alt={path}
              src={data.content}
              style={zoom ? { width: `${zoom}%`, maxWidth: 'none', maxHeight: 'none' } : undefined}
            />
          </div>
          <div className={styles.bar}>
            <Button
              aria-label="缩小"
              icon={<ZoomOutOutlined />}
              onClick={() => setZoom(Math.max(25, (zoom ?? 100) - 25))}
            />
            <Button onClick={() => setZoom(undefined)}>适应窗口</Button>
            <Button
              aria-label="放大"
              icon={<ZoomInOutlined />}
              onClick={() => setZoom(Math.min(400, (zoom ?? 100) + 25))}
            />
          </div>
        </>
      ) : data.kind === 'text' ? (
        <>
          {md && !raw ? (
            <div className={styles.document}>
              <FileBase value={path}>
                <Markdown streaming={false} text={data.content} />
              </FileBase>
            </div>
          ) : (
            <Source text={data.content} ext={ext} line={item.line} />
          )}
          <div className={styles.info}>
            只读　·　UTF-8　·　{ext.toUpperCase()}
            {item.line ? `　·　第 ${item.line} 行` : ''}
          </div>
        </>
      ) : null}
    </div>
  )
}
