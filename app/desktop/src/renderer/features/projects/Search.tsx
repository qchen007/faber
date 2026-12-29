import { SearchOutlined } from '@ant-design/icons'
import type { Chat } from '@faber/sdk'
import { Input, Modal, Segmented } from 'antd'
import { useEffect, useState } from 'react'
import { client } from '../../state/client'
import { type ChatActions, ChatRow } from './ChatRow'
import styles from './Search.module.css'

interface Props {
  actions: ChatActions
  visible: Chat[]
  archived: Chat[]
  onClose(): void
}

export function Search({ actions, visible, archived, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [archive, setArchive] = useState(false)
  const [matches, setMatches] = useState<string[]>()
  const [error, setError] = useState(false)
  const { projects } = actions
  const chats = archive ? archived : visible
  useEffect(() => {
    let disposed = false
    setError(false)
    setMatches(undefined)
    if (!query.trim()) return
    if (!chats.length) {
      setMatches([])
      return
    }
    const timer = setTimeout(() => {
      client
        .search(query.trim())
        .then((ids) => {
          if (!disposed) setMatches(ids)
        })
        .catch(() => {
          if (!disposed) setError(true)
        })
    }, 160)
    return () => {
      clearTimeout(timer)
      disposed = true
    }
  }, [query, chats])

  const rows = chats.filter((c) => !query.trim() || matches?.includes(c.id))

  return (
    <Modal open title="搜索聊天" footer={null} onCancel={onClose} width={550}>
      <Input
        autoFocus
        aria-label="搜索聊天内容"
        prefix={<SearchOutlined />}
        allowClear
        maxLength={200}
        size="large"
        placeholder="搜索聊天标题和消息"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Segmented
        className={styles.switch}
        options={['聊天', '已归档']}
        value={archive ? '已归档' : '聊天'}
        onChange={(v) => setArchive(v === '已归档')}
      />
      <div className={styles.list}>
        {rows.map((chat) => (
          <ChatRow
            key={chat.id}
            chat={chat}
            actions={actions}
            meta={projects.find((p) => p.id === chat.projectId)?.name}
          />
        ))}
        {!rows.length && (
          <p className={styles.quiet}>
            {error ? '搜索失败，请重试' : query.trim() && !matches ? '搜索中…' : '没有匹配的聊天'}
          </p>
        )}
      </div>
    </Modal>
  )
}
