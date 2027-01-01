import { App } from 'antd'
import { Children, memo, type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import highlight from 'rehype-highlight'
import gfm from 'remark-gfm'
import { client } from '../../state/client'
import { ResourceLink, ResourceText, usePanel } from '../panel/context'
import { CodeBlock } from './CodeBlock'
import styles from './Markdown.module.css'

function linked(children: ReactNode) {
  return Children.map(children, (child) =>
    typeof child === 'string' ? <ResourceText text={child} /> : child,
  )
}

const components: Components = {
  pre: CodeBlock,
  p: ({ children }) => <p>{linked(children)}</p>,
  li: ({ children }) => <li>{linked(children)}</li>,
  code: ({ children, className, node, ...props }) => (
    <code {...props} className={className}>
      {className || typeof children !== 'string' || children.includes('\n') ? children : linked(children)}
    </code>
  ),
  table: ({ children }) => (
    <div className={styles.table}>
      <table>{children}</table>
    </div>
  ),
  img: ({ alt }) => (
    <span>
      〔图片未加载{alt && ' · '}
      {alt}〕
    </span>
  ),
  a: function SafeLink({ href, children }) {
    const { message } = App.useApp()
    const panel = usePanel()
    if (panel && href) return <ResourceLink value={href}>{children}</ResourceLink>
    if (!href || !/^https?:\/\//i.test(href)) return <>{children}</>
    return (
      <button
        type="button"
        className="plain"
        title={href}
        onClick={() => void client.openLink?.(href).catch(() => message.error('无法打开此链接。'))}
      >
        {children}
      </button>
    )
  },
}

const Content = memo(function Content({ text, streaming }: { text: string; streaming: boolean }) {
  // Bound the cost of highlighting untrusted code. Leave unfinished fences to the Markdown parser.
  return (
    <div className={styles.body}>
      <ReactMarkdown
        skipHtml
        components={components}
        remarkPlugins={[gfm]}
        rehypePlugins={streaming || text.length > 100_000 ? [] : [highlight]}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})

export const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming: boolean }) {
  const [preview, setPreview] = useState(text)
  const flush = useEffectEvent(() => setPreview(text))
  useEffect(() => {
    if (!streaming) return
    const timer = setInterval(() => flush(), 100)
    return () => clearInterval(timer)
  }, [streaming])
  return <Content text={streaming ? preview : text} streaming={streaming} />
})
