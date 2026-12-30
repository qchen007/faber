import { CodeOutlined, FileMarkdownOutlined, RightOutlined } from '@ant-design/icons'
import type { DraftSummary } from '@faber/sdk'
import styles from './DraftList.module.css'

export function DraftList({
  drafts,
  onOpenDraft,
}: {
  drafts: DraftSummary[]
  onOpenDraft(id: string): void
}) {
  return (
    <div className={styles.list}>
      {drafts.map((d) => (
        <button
          type="button"
          className="plain"
          key={d.artifactId}
          onClick={() => onOpenDraft(d.artifactId)}
          aria-label={`打开草稿 ${d.input}`}
        >
          <i>{d.kind === 'skill' ? <FileMarkdownOutlined /> : <CodeOutlined />}</i>
          <span>
            {d.input.replace(/^\/(skill|plugin)\s+create\s+/, '')}
            <small>
              {d.kind === 'document' ? '文档' : d.kind === 'skill' ? 'SKILL.md' : 'plugin.json'} · 版本{' '}
              {d.version} · {new Date(d.createdAt).toLocaleString()}
            </small>
          </span>
          <RightOutlined />
        </button>
      ))}
    </div>
  )
}
