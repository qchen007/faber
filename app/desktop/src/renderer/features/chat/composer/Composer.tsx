import {
  ApiOutlined,
  ArrowUpOutlined,
  BulbOutlined,
  CodeOutlined,
  PlusOutlined,
  SafetyOutlined,
} from '@ant-design/icons'
import type { Suggestion } from '@faber/sdk'
import { App, Button, Checkbox, Input, type InputRef, Popover } from 'antd'
import { type ReactNode, type RefObject, useState } from 'react'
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
  editor: RefObject<InputRef | null>
  contextBar?: ReactNode
  modelPicker: ReactNode
  permission?: ReactNode
  coding?: boolean
  automatic?: boolean
  followUp?: ReactNode
  acceptance: string
  onAcceptance(value: string): void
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
  editor,
  contextBar,
  modelPicker,
  permission,
  coding,
  automatic,
  followUp,
  acceptance,
  onAcceptance,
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
  const [menu, setMenu] = useState<'auto' | 'all' | 'closed'>('auto')
  const candidates = menu === 'closed' || !canSend ? [] : menu === 'all' ? commands : suggest(input, commands)
  const allowSources = !coding || (automatic && !followUp)
  const repository = coding && !(sources.length && allowSources) && !input.trimStart().startsWith('/')

  function send(value: string, source: Command['source']) {
    if (!value.trim() || !canSend || (!modelReady && !value.trimStart().startsWith('/'))) return
    setMenu('closed')
    if (sources.length && allowSources && !value.trimStart().startsWith('/')) {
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
      {contextBar}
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
        {repository && followUp}
        {!!sources.length && allowSources && (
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
          autoSize={{ minRows: empty ? 3 : 2, maxRows: 5 }}
          maxLength={4000}
          value={input}
          onChange={(event) => {
            setMenu('auto')
            onChange(event.target.value)
          }}
          placeholder={
            repository && followUp
              ? '补充要求，或说明还需要调整的地方…'
              : repository && !automatic
                ? '描述要在项目中完成的工作…'
                : modelReady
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
            icon={modelReady ? <CodeOutlined /> : <PlusOutlined />}
            title="本地命令"
            aria-label="本地命令"
            disabled={!canSend}
            aria-expanded={!!candidates.length}
            onClick={() => {
              setMenu(candidates.length ? 'closed' : 'all')
              editor.current?.focus()
            }}
          />
          {allowSources && modelReady && client.selectSources && (
            <Button
              size="small"
              type="text"
              aria-label="Agent 资料"
              icon={<PlusOutlined />}
              disabled={!canSend || !toolsReady}
              loading={choosing}
              title={
                toolsReady
                  ? '选择本次 Agent 可读资料，发送前单独审批'
                  : '需要支持工具调用的 Chat Completions 模型'
              }
              onClick={chooseSources}
            />
          )}
          {permission ?? (
            <Popover
              trigger="click"
              title="默认权限"
              content={<p>仅使用选定的资料。读取、外发和写入需另行确认。</p>}
            >
              <Button size="small" type="text" icon={<SafetyOutlined />}>
                默认权限
              </Button>
            </Popover>
          )}
          {repository && !followUp && (
            <Popover
              trigger="click"
              title="验收要求（可选）"
              content={
                <Input.TextArea
                  aria-label="验收要求"
                  maxLength={800}
                  rows={3}
                  style={{ width: 280 }}
                  placeholder="例如，保留现有行为并补回归测试"
                  value={acceptance}
                  onChange={(e) => onAcceptance(e.target.value)}
                />
              }
            >
              <Button size="small" type="text" title="验收要求">
                {acceptance ? '已设验收' : '验收'}
              </Button>
            </Popover>
          )}
          {modelReady && <ContextMenu {...context} disabled={!canSend} empty={empty} />}
          <div className={styles.send}>
            {modelPicker}
            <Button
              aria-label="发送"
              type="primary"
              shape="circle"
              icon={<ArrowUpOutlined />}
              loading={isSubmitting}
              disabled={!input.trim() || !canSend || (!modelReady && !input.trimStart().startsWith('/'))}
              onClick={() => send(input, 'editor')}
            />
          </div>
        </footer>
      </div>
      {empty && !coding && !modelReady && (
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
