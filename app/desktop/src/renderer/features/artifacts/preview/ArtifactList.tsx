import { Button, Empty } from 'antd'
import type { Entry } from '@faber/sdk'

interface Props {
  entries: Entry[]
  open(id: string): void
}

export function ArtifactList({ entries, open }: Props) {
  const drafts = entries.flatMap(({ task, run, artifactId }) =>
    artifactId ? [{ id: artifactId, name: task.input, date: run.updatedAt }] : []
  ).sort((a, b) => b.date - a.date)

  return <section className="feature-page">
    <h1>成果</h1>
    <p>最近任务中生成的草稿。修订会保留原始预览，不会安装或启用扩展。</p>
    {drafts.length ? drafts.map(item =>
      <div className="feature-row" key={item.id}>
        <div><strong>{item.name}</strong><small>{new Date(item.date).toLocaleString()}</small></div>
        <Button onClick={() => open(item.id)}>打开草稿</Button>
      </div>) : <Empty description="创建技能或插件后，草稿会显示在这里" />}
  </section>
}
