import { FileMarkdownOutlined, CodeOutlined, RightOutlined } from '@ant-design/icons'
import type { DraftSummary } from '@faber/sdk'

export function DraftList({ drafts, open }: { drafts: DraftSummary[]; open(id: string): void }) {
  return <div className="draft-list">
    {drafts.map(d => <button key={d.artifactId} onClick={() => open(d.artifactId)} aria-label={'打开草稿 ' + d.input}>
      <i>{d.kind === 'skill' ? <FileMarkdownOutlined /> : <CodeOutlined />}</i>
      <span>{d.input.replace(/^\/(skill|plugin)\s+create\s+/, '')}
        <small>{d.kind === 'skill' ? 'SKILL.md' : 'plugin.json'} · 版本 {d.version} · {new Date(d.createdAt).toLocaleString()}</small>
      </span>
      <RightOutlined />
    </button>)}
  </div>
}
