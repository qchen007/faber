import {
  ApiOutlined,
  ArrowUpOutlined,
  BulbOutlined,
  CaretRightFilled,
  CodeOutlined,
  PauseOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import type { Entry, Suggestion } from '@faber/sdk'
import { App, Button, Checkbox, Input, type InputRef } from 'antd'
import { type ReactNode, type RefObject, useState } from 'react'
import { expectsName } from '../../../shared/commands'
import { client } from '../../../state/client'
import type { Command } from '../../../state/submission'
import styles from './Composer.module.css'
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
  permission: ReactNode
  followUp?: ReactNode
  sessionId: string
  toolsReady: boolean
  commands: Suggestion[]
  input: string
  empty: boolean
  canSend: boolean
  modelReady: boolean
  modelUnavailable: boolean
  isSubmitting: boolean
  activeRun?: Entry['run']
  paused: boolean
  onToggleRun(): Promise<void>
  enterToSend: boolean
  onChange(value: string): void
  onSubmit(command: Command): void
}

export function Composer({
  editor,
  contextBar,
  modelPicker,
  permission,
  followUp,
  sessionId,
  toolsReady,
  commands,
  input,
  empty,
  canSend,
  modelReady,
  modelUnavailable,
  isSubmitting,
  activeRun,
  paused,
  onToggleRun,
  enterToSend,
  onChange,
  onSubmit,
}: Props) {
  const { message } = App.useApp()
  const [sources, setSources] = useState<{ id: string; name: string }[]>([])
  const [partial, setPartial] = useState(false)
  const [document, setDocument] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [switching, setSwitching] = useState(false)
  const controlLabel = paused ? '继续' : '暂停'
  async function chooseSources() {
    if (!toolsReady || !client.selectSources) return
    setChoosing(true)
    try {
      const picked = await client.selectSources(sessionId)
      if (picked.length) {
        setSources(picked)
        setPartial(false)
        setDocument(false)
      }
    } catch {
      void message.error('请选择最多 8 个普通文本文件，每个文件不超过 2 MiB。')
    } finally {
      setChoosing(false)
    }
  }
  const [menu, setMenu] = useState(true)
  const candidates = menu && canSend ? suggest(input, commands) : []
  const showFollowUp = !sources.length && !input.trimStart().startsWith('/')

  function send(value: string, source: Command['source']) {
    if (!value.trim() || !canSend || (!modelReady && !value.trimStart().startsWith('/'))) return
    setMenu(false)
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
        },
      })
      setSources([])
    } else onSubmit({ input: value.trim(), source })
    editor.current?.focus()
  }

  function choose(name: string) {
    const completing = input.startsWith('/') && name.startsWith(input)
    if (!expectsName(name)) return send(name, completing ? 'completion' : 'shortcut')
    setMenu(false)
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
        {showFollowUp && followUp}
        {!!sources.length && (
          <div className={styles.sources}>
            <strong>本次资料</strong>
            {sources.map((s, i) => (
              <span key={s.id}>
                {String.fromCharCode(65 + i)} · {s.name}
              </span>
            ))}
            <Checkbox checked={document} onChange={(e) => setDocument(e.target.checked)}>
              带引用文档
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
            setMenu(true)
            onChange(event.target.value)
          }}
          placeholder={
            showFollowUp && followUp
              ? '补充要求，或说明还需要调整的地方…'
              : modelReady
                ? '输入消息…'
                : modelUnavailable
                  ? '模型暂不可用，输入 / 使用本地命令'
                  : '输入 / 查看本地命令，或前往设置配置模型'
          }
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') setMenu(false)
            if (enterToSend && event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send(input, 'editor')
            }
          }}
        />
        <footer className={styles.tools}>
          {client.selectSources && (
            <Button
              size="small"
              type="text"
              aria-label="添加文件"
              icon={<PlusOutlined />}
              disabled={!canSend || !toolsReady}
              loading={choosing}
              title={
                toolsReady ? '添加文件，按需向当前模型发送内容' : '需要支持工具调用的 Chat Completions 模型'
              }
              onClick={chooseSources}
            />
          )}
          {permission}
          <div className={styles.send}>
            {modelPicker}
            {activeRun?.model || activeRun?.agent ? (
              <Button
                aria-label={controlLabel}
                title={controlLabel}
                type="primary"
                shape="circle"
                icon={paused ? <CaretRightFilled /> : <PauseOutlined />}
                loading={switching}
                disabled={activeRun.status !== 'running'}
                onClick={() => {
                  setSwitching(true)
                  void onToggleRun().finally(() => setSwitching(false))
                }}
              />
            ) : (
              <Button
                aria-label="发送"
                type="primary"
                shape="circle"
                icon={<ArrowUpOutlined />}
                loading={isSubmitting}
                disabled={!input.trim() || !canSend || (!modelReady && !input.trimStart().startsWith('/'))}
                onClick={() => send(input, 'editor')}
              />
            )}
          </div>
        </footer>
      </div>
      {empty && !modelReady && (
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
