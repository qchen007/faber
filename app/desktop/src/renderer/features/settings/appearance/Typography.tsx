import type { Appearance } from '@faber/sdk'
import { AutoComplete, Select } from 'antd'
import { useState } from 'react'
import styles from './Appearance.module.css'

type TypographyValue = Appearance['typography']
const roles = [
  { id: 'ui', name: '界面', min: 12, max: 20 },
  { id: 'content', name: '内容', min: 12, max: 28 },
  { id: 'code', name: '代码', min: 10, max: 24 },
] as const
const fonts = [
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'SimSun',
  'PingFang SC',
  'Noto Sans CJK SC',
  'Segoe UI',
  'Arial',
  'Georgia',
]
const codeFonts = ['Consolas', 'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Menlo', 'Courier New']

function Family({
  name,
  code,
  value,
  onChange,
}: {
  name: string
  code: boolean
  value: string
  onChange(family: string): void
}) {
  const [draft, setDraft] = useState<string>()
  const valid = draft === undefined || /^[\p{L}\p{M}\p{N} ._()-]{0,80}$/u.test(draft)
  return (
    <AutoComplete
      aria-label={`${name}字体`}
      allowClear
      virtual={false}
      value={draft ?? value}
      status={valid ? undefined : 'error'}
      placeholder={code ? '系统等宽字体' : '系统默认'}
      options={(code ? codeFonts : fonts).map((font) => ({ value: font }))}
      onChange={(family) => {
        setDraft(family)
        if (!family) onChange('')
      }}
      onSelect={(family) => {
        setDraft(undefined)
        onChange(family)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing && valid && draft !== undefined) {
          onChange(draft.trim())
        }
      }}
      onBlur={() => {
        if (valid && draft !== undefined) onChange(draft.trim())
        setDraft(undefined)
      }}
    />
  )
}

export function Typography({
  value,
  onChange,
}: {
  value: TypographyValue
  onChange(value: TypographyValue): void
}) {
  return (
    <section>
      <h2>字体与排版</h2>
      <small>选择常用字体，或输入本机字体名称。清空后恢复系统默认。</small>
      {roles.map(({ id, name, min, max }) => (
        <div className={styles.fontRow} key={id}>
          <strong>{name}字体</strong>
          <Family
            code={id === 'code'}
            name={name}
            value={value[id].family}
            onChange={(family) => onChange({ ...value, [id]: { ...value[id], family } })}
          />
          <Select
            aria-label={`${name}字号`}
            virtual={false}
            value={value[id].size}
            options={Array.from({ length: max - min + 1 }, (_, i) => ({
              value: min + i,
              label: `${min + i} px`,
            }))}
            onChange={(size) => onChange({ ...value, [id]: { ...value[id], size } })}
          />
        </div>
      ))}
      <section className={styles.preview} aria-label="字体预览">
        <strong>Faber · 排版预览</strong>
        <p>今天想做什么？让每个想法都有一个起点。</p>
        <pre>
          <span>const</span> greeting = "Hello, Faber!"
        </pre>
      </section>
    </section>
  )
}
