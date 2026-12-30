import { App, Button } from 'antd'
import { useRef, useState } from 'react'
import type { Components } from 'react-markdown'
import styles from './Markdown.module.css'

export const CodeBlock: NonNullable<Components['pre']> = ({ node, children }) => {
  const { message } = App.useApp()
  const ref = useRef<HTMLPreElement>(null)
  const [expanded, setExpanded] = useState(false)
  const code = node?.children[0]
  const classes = code?.type === 'element' ? code.properties.className : undefined
  const language = Array.isArray(classes) && classes.find((c) => String(c).startsWith('language-'))
  const long = (node?.position?.end.line ?? 0) - (node?.position?.start.line ?? 0) > 20
  async function copy() {
    try {
      await navigator.clipboard.writeText((ref.current?.textContent ?? '').replace(/\n$/, ''))
      void message.success('代码已复制')
    } catch {
      void message.error('复制失败，请手动复制。')
    }
  }
  return (
    <div className={styles.block}>
      <div className={styles.bar}>
        <span>{language ? String(language).slice(9) : '代码'}</span>
        {long && (
          <Button type="text" size="small" onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起' : '展开全部'}
          </Button>
        )}
        <Button type="text" size="small" onClick={copy}>
          复制代码
        </Button>
      </div>
      <pre ref={ref} className={long && !expanded ? styles.short : undefined}>
        {children}
      </pre>
    </div>
  )
}
