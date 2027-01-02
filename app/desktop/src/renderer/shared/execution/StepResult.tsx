import { LoadingOutlined, RightOutlined } from '@ant-design/icons'
import { type ReactNode, useState } from 'react'
import { client, explain } from '../../state/client'
import { Patch } from '../panel/Views'
import styles from './AgentTimeline.module.css'

type Result = Awaited<ReturnType<typeof client.readStepResult>>

function Contents({ result }: { result: Result }) {
  if (result.kind === 'read') {
    const lines = result.text.split('\n').map((_, index) => result.start + index)
    return (
      <div className={styles.source}>
        <pre aria-hidden="true">{lines.join('\n')}</pre>
        <pre>{result.text}</pre>
      </div>
    )
  }
  if (result.kind === 'check')
    return <pre>{[result.report.command, result.report.environment, result.report.log].join('\n')}</pre>
  if (result.kind === 'change')
    return (
      <>
        {result.files.map((file) => (
          <Patch key={file.path} file={file} />
        ))}
      </>
    )
  const { paths, count, offset, more } = result
  return (
    <>
      <pre>{paths.join('\n') || '此页没有文件'}</pre>
      {paths.length < count ? (
        <small>
          这条历史记录只保留了前 {paths.length} 项，共 {count} 项。
        </small>
      ) : (
        !!count &&
        (offset > 0 || more) && (
          <small>
            第 {offset + 1}–{offset + count} 项{more && ' · 还有更多文件'}
          </small>
        )
      )}
    </>
  )
}

interface Props {
  runId: string
  sequence: number
  children: ReactNode
  link?: ReactNode
}

// Fetch the exact saved page on first expansion. The file on disk may have changed since this turn.
export function StepResult({ runId, sequence, children, link }: Props) {
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function load() {
    if (loading || result) return
    setLoading(true)
    setError('')
    try {
      setResult(await client.readStepResult(runId, sequence))
    } catch (cause) {
      setError(explain(cause))
    } finally {
      setLoading(false)
    }
  }
  return (
    <details
      className={styles.result}
      onToggle={(event) => {
        if (event.currentTarget.open) void load()
      }}
    >
      <summary className={styles.body}>
        {children}
        <RightOutlined />
      </summary>
      <div className={styles.snapshot}>
        {result && <Contents result={result} />}
        {loading && <LoadingOutlined aria-label="正在读取记录" />}
        {error && (
          <span role="alert">
            {error}{' '}
            <button type="button" className="plain resource-link" onClick={load}>
              重试
            </button>
          </span>
        )}
        {link}
      </div>
    </details>
  )
}
