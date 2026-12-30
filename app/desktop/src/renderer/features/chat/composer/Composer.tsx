import { ApiOutlined, ArrowUpOutlined, BulbOutlined, CodeOutlined } from '@ant-design/icons'
import type { Suggestion } from '@faber/sdk'
import { Button, Input, type InputRef } from 'antd'
import { useRef, useState } from 'react'
import { expectsName } from '../../../shared/commands'
import type { Command } from '../../../state/submission'
import styles from './Composer.module.css'
import { ContextMenu, type ContextProps } from './ContextMenu'
import { suggest } from './commands/suggest'

const shortcuts = [
  { name: '/skill create', title: '创建技能', icon: <BulbOutlined /> },
  { name: '/plugin create', title: '创建插件', icon: <ApiOutlined /> },
  { name: '/help', title: '查看命令', icon: <CodeOutlined /> },
]

interface Props {
  commands: Suggestion[]
  input: string
  empty: boolean
  canSend: boolean
  modelReady: boolean
  context: ContextProps
  modelUnavailable: boolean
  isSubmitting: boolean
  enterToSend: boolean
  onChange(value: string): void
  onSubmit(command: Command): void
}

export function Composer({
  commands,
  input,
  empty,
  canSend,
  modelReady,
  context,
  modelUnavailable,
  isSubmitting,
  enterToSend,
  onChange,
  onSubmit,
}: Props) {
  const editor = useRef<InputRef>(null)
  const [menu, setMenu] = useState<'auto' | 'all' | 'closed'>('auto')
  const candidates = menu === 'closed' || !canSend ? [] : menu === 'all' ? commands : suggest(input, commands)

  function send(value: string, source: Command['source']) {
    if (!value.trim() || !canSend || (!modelReady && !value.trimStart().startsWith('/'))) return
    setMenu('closed')
    onSubmit({ input: value.trim(), source })
    editor.current?.focus()
  }

  function choose(name: string) {
    const completing = input.startsWith('/') && name.startsWith(input)
    if (!expectsName(name)) return send(name, completing ? 'completion' : 'shortcut')
    setMenu('closed')
    onChange(`${name} ${completing ? '' : input}`)
    editor.current?.focus({ cursor: 'end' })
  }

  return (
    <section className={styles.compose} data-welcome={empty || undefined}>
      <div className={styles.box}>
        {!!candidates.length && (
          <fieldset aria-label="命令补全" className={styles.suggestions}>
            {candidates.map((item) => (
              <Button
                key={item.name}
                type="text"
                disabled={expectsName(item.name) && input.length + item.name.length + 1 > 4000}
                onClick={() => choose(item.name)}
              >
                <b>{item.name}</b> {item.description}
              </Button>
            ))}
          </fieldset>
        )}
        <Input.TextArea
          className={styles.editor}
          ref={editor}
          autoFocus
          variant="borderless"
          aria-label="聊天输入框"
          autoSize={{ minRows: 3, maxRows: 5 }}
          maxLength={4000}
          value={input}
          onChange={(event) => {
            setMenu('auto')
            onChange(event.target.value)
          }}
          placeholder={
            modelReady
              ? '输入消息，或输入 / 使用本地命令'
              : modelUnavailable
                ? '模型暂不可用，输入 / 使用本地命令'
                : '输入 / 查看本地命令，或前往设置配置模型'
          }
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') setMenu('closed')
            if (enterToSend && event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send(input, 'editor')
            }
          }}
        />
        <footer className={styles.tools}>
          <Button
            type="text"
            size="small"
            icon={<CodeOutlined />}
            disabled={!canSend}
            aria-expanded={!!candidates.length}
            onClick={() => {
              setMenu(candidates.length ? 'closed' : 'all')
              editor.current?.focus()
            }}
          >
            本地命令
          </Button>
          {modelReady && <ContextMenu {...context} disabled={!canSend} empty={empty} />}
          <Button
            aria-label="发送"
            type="primary"
            shape="circle"
            icon={<ArrowUpOutlined />}
            loading={isSubmitting}
            disabled={!input.trim() || !canSend || (!modelReady && !input.trimStart().startsWith('/'))}
            onClick={() => send(input, 'editor')}
          />
        </footer>
      </div>
      {empty && (
        <div className={styles.shortcuts}>
          {shortcuts
            .filter(
              (item) =>
                (!input || !expectsName(item.name)) && commands.some((command) => command.name === item.name),
            )
            .map((item) => (
              <Button
                key={item.name}
                shape="round"
                icon={item.icon}
                disabled={!canSend}
                onClick={() => (expectsName(item.name) ? choose(item.name) : send(item.name, 'shortcut'))}
              >
                {item.title}
              </Button>
            ))}
        </div>
      )}
    </section>
  )
}
