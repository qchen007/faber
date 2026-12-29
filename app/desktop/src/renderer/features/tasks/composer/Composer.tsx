import type { RefObject } from 'react'
import { Button, Input, type InputRef } from 'antd'
import { ApiOutlined, ArrowUpOutlined, BulbOutlined, CodeOutlined } from '@ant-design/icons'
import type { Suggestion } from '@faber/sdk'
import { suggest } from './commands/suggest'
import { expectsName } from './commands/arguments'

const shortcuts = [
  { name: '/skill create', title: '创建技能', icon: <BulbOutlined /> },
  { name: '/plugin create', title: '创建插件', icon: <ApiOutlined /> },
  { name: '/help', title: '查看命令', icon: <CodeOutlined /> },
]

interface Props {
  commands: Suggestion[]
  editor: RefObject<InputRef | null>
  input: string
  setInput(value: string): void
  submit(value: string): Promise<void>
  empty: boolean
  error: string
  busy: boolean
  ready: boolean
  enterToSend: boolean
}

export function Composer(props: Props) {
  const { commands, editor, input, setInput, submit, empty, error, busy, ready, enterToSend } = props
  const candidates = suggest(input, commands)

  async function send(value: string) {
    const prompt = value.trim()
    if (!prompt || busy) return
    setInput('')
    await submit(prompt)
    editor.current?.focus()
  }

  function choose(name: string) {
    if (!expectsName(name)) return void send(name)
    setInput(name + ' ')
    editor.current?.focus({ cursor: 'end' })
  }

  return <section className={empty ? 'compose welcome' : 'compose'}>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="box">
      {!!candidates.length && <div className="suggestions">
        {candidates.map(item => <Button key={item.name} type="text" onClick={() => choose(item.name)}>
          <b>{item.name}</b> {item.description}
        </Button>)}
      </div>}
      <Input.TextArea ref={editor} autoFocus variant="borderless" aria-label="命令输入框"
        autoSize={{ minRows: 2, maxRows: 5 }} maxLength={4000}
        value={input} onChange={event => setInput(event.target.value)}
        placeholder="输入命令，例如 /skill create 周报助手"
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (enterToSend && event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void send(input)
          }
        }} />
      <footer>
        <Button type="text" size="small" icon={<CodeOutlined />} onClick={() => {
          setInput('/')
          editor.current?.focus()
        }}>命令</Button>
        <Button aria-label="发送" type="primary" shape="circle" icon={<ArrowUpOutlined />}
          loading={ready && busy} disabled={!input.trim() || busy} onClick={() => void send(input)} />
      </footer>
    </div>
    {empty && <div className="shortcuts">
      {shortcuts.filter(item => commands.some(command => command.name === item.name)).map(item =>
        <Button key={item.name} shape="round" icon={item.icon} onClick={() => choose(item.name)}>
          {item.title}
        </Button>)}
    </div>}
  </section>
}
