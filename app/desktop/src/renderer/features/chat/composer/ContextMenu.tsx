import { DownOutlined } from '@ant-design/icons'
import type { RunContext } from '@faber/sdk'
import { App, Button, Dropdown } from 'antd'
import styles from './Composer.module.css'

export interface ContextProps {
  enabled: boolean
  single: boolean
  last?: RunContext
  onSingle(value: boolean): void
  onEnabled(value: boolean): void
  onReset(): Promise<boolean>
}

export function ContextMenu({
  enabled,
  single,
  last,
  disabled,
  empty,
  onEnabled,
  onSingle,
  onReset,
}: ContextProps & { disabled: boolean; empty: boolean }) {
  const { modal } = App.useApp()
  const label = !enabled ? '上下文已关闭' : single ? '仅本次不带历史' : '上下文'
  const usage =
    last &&
    [
      '上次',
      last.sourceRunIds.length,
      '轮 · 约',
      last.estimatedTokens,
      '/',
      last.contextWindow,
      'Tokens',
      last.truncated ? '· 已裁剪' : '',
    ].join(' ')
  return (
    <Dropdown
      trigger={['click']}
      disabled={disabled}
      menu={{
        selectable: true,
        selectedKeys: [!enabled ? 'off' : single ? 'once' : 'on'],
        items: [
          ...(usage ? [{ key: 'usage', disabled: true, label: usage }] : []),
          { key: 'on', label: '使用会话历史' },
          { key: 'once', label: '仅下一条不带历史', disabled: !enabled },
          { key: 'off', label: '关闭会话上下文' },
          { type: 'divider' },
          { key: 'reset', label: '从这里重新开始', disabled: empty },
        ],
        onClick: ({ key }) => {
          if (key === 'reset')
            modal.confirm({
              title: '重置上下文？',
              content: '接下来的对话不再引用此前的消息。聊天记录会保留。',
              okText: '重置',
              cancelText: '取消',
              onOk: onReset,
            })
          else if (key === 'once') onSingle(true)
          else if (key === 'on' && enabled) onSingle(false)
          else onEnabled(key === 'on')
        },
      }}
    >
      <Button className={styles.context} size="small" type="text" title={usage} aria-label="上下文设置">
        <span>
          {label}
          {enabled && !single && last ? (
            <span
              className={styles.usage}
            >{` · ${last.sourceRunIds.length} 轮${last.truncated ? '（已裁剪）' : ''}`}</span>
          ) : (
            ''
          )}
        </span>
        <DownOutlined />
      </Button>
    </Dropdown>
  )
}
