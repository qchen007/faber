import { useEffect, useState } from 'react'
import { Input, Modal, Segmented } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import { client } from '../../state/client'
import type { DesktopRuntime } from '../../state/use-runtime'
import { ChatMenu } from './ChatMenu'

export function Search({ runtime, openChat, onRemoved, close }: {
  runtime: DesktopRuntime; openChat(id: string): void; onRemoved(id: string): void; close(): void
}) {
  const [query, setQuery] = useState('')
  const [archive, setArchive] = useState(false)
  const [matches, setMatches] = useState<string[]>()
  const [error, setError] = useState(false)
  const { chats, projects, schedules } = runtime.workspace
  useEffect(() => {
    let disposed = false
    setError(false)
    setMatches(undefined)
    if (!query.trim()) return
    const timer = setTimeout(() => {
      client.search(query.trim()).then(ids => {
        if (!disposed) setMatches(ids)
      }).catch(() => { if (!disposed) setError(true) })
    }, 160)
    return () => { clearTimeout(timer); disposed = true }
  }, [query, chats])

  const rows = chats.filter(c => c.archived === archive && !schedules.some(s => s.id === c.id) &&
    (!query.trim() || matches?.includes(c.id)))

  return <Modal open title="搜索聊天" footer={null} onCancel={close} width={550}>
    <Input autoFocus aria-label="搜索聊天内容" prefix={<SearchOutlined />} allowClear maxLength={200} size="large"
      placeholder="搜索聊天标题和消息" value={query} onChange={e => setQuery(e.target.value)} />
    <Segmented className="search-switch" options={['聊天', '已归档']} value={archive ? '已归档' : '聊天'}
      onChange={v => setArchive(v === '已归档')} />
    <div className="search-list">
      {rows.map(c => <div className="chat-row" key={c.id}>
        <button className="row-label" onClick={() => { close(); openChat(c.id) }}>
          <span>{c.title}</span><small>{projects.find(p => p.id === c.projectId)?.name}</small>
        </button>
        <ChatMenu chat={c} runtime={runtime} onRemoved={onRemoved} />
      </div>)}
      {!rows.length && <p className="quiet">{error ? '搜索失败，请重试' : query.trim() && !matches ? '搜索中…' : '没有匹配的聊天'}</p>}
    </div>
  </Modal>
}
