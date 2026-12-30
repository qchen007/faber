import { ApiOutlined, ArrowUpOutlined, BulbOutlined, CodeOutlined } from '@ant-design/icons'
import type { Suggestion } from '@faber/sdk'
import { App, Button, Checkbox, Input, type InputRef } from 'antd'
import { useRef, useState } from 'react'
import { expectsName } from '../../../shared/commands'
import { client } from '../../../state/client'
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
  sessionId: string
  toolsReady: boolean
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
  sessionId,
  toolsReady,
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
  const { message } = App.useApp()
  const [sources, setSources] = useState<{ id: string; name: string }[]>([])
  const [patch, setPatch] = useState(false)
  const [check, setCheck] = useState(false)
  const [partial, setPartial] = useState(false)
  const [document, setDocument] = useState(true)
  const [choosing, setChoosing] = useState(false)
  async function chooseSources() {
    if (!toolsReady || !client.selectSources) return
    setChoosing(true)
    try {
      const picked = await client.selectSources(sessionId)
      if (picked.length) {
        setSources(picked)
        setPartial(false)
        setPatch(false)
        setCheck(false)
        setDocument(true)
      }
    } catch {
      void message.error('请选择最多 8 个普通文本文件，每个文件不超过 2 MiB。')
    } finally {
      setChoosing(false)
    }
  }
  const editor = useRef<InputRef>(null)
  const [menu, setMenu] = useState<'auto' | 'all' | 'closed'>('auto')
  const candidates = menu === 'closed' || !canSend ? [] : menu === 'all' ? commands : suggest(input, commands)

  function send(value: string, source: Command['source']) {
    if (!value.trim() || !canSend || (!modelReady && !value.trimStart().startsWith('/'))) return
    setMenu('closed')
    if (sources.length && !value.trimStart().startsWith('/')) {
      if (!toolsReady || choosing) {
        void message.error('请切换到支持工具的 Chat Completions 模型。')
        return
      }
      onSubmit({
        input: value.trim(),
        source,
        agent: {
          mode: 'agent',
          selectionIds: sources.map((s) => s.id),
          deliverable: document ? 'document' : 'answer',
          allowPartial: partial,
          ...(patch && { patch: true }),
          ...(check && { check: true }),
        },
      })
      setSources([])
    } else onSubmit({ input: value.trim(), source })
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
        {!!sources.length && (
          <div className={styles.sources}>
            <strong>Agent · 本次资料</strong>
            {sources.map((s, i) => (
              <span key={s.id}>
                {String.fromCharCode(65 + i)} · {s.name}
              </span>
            ))}
            <Checkbox
              disabled={patch || check}
              checked={document}
              onChange={(e) => setDocument(e.target.checked)}
            >
              带引用文档
            </Checkbox>
            <Checkbox
              checked={patch}
              onChange={(e) => {
                setPatch(e.target.checked)
                setDocument(false)
              }}
            >
              申请修改文件
            </Checkbox>
            <Checkbox
              checked={check}
              onChange={(e) => {
                setCheck(e.target.checked)
                setDocument(false)
              }}
            >
              检查 JS 语法
            </Checkbox>
            <Checkbox checked={partial} onChange={(e) => setPartial(e.target.checked)}>
              允许部分结果
            </Checkbox>
            <Button size="small" type="text" onClick={() => setSources([])}>
              移除资料
            </Button>
          </div>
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
          {modelReady && client.selectSources && (
            <Button
              size="small"
              type="text"
              disabled={!canSend || !toolsReady}
              loading={choosing}
              title={
                toolsReady
                  ? '选择本次 Agent 可读资料，发送前单独审批'
                  : '需要支持工具调用的 Chat Completions 模型'
              }
              onClick={chooseSources}
            >
              Agent 资料
            </Button>
          )}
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
