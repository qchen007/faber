import { ApiOutlined, BulbOutlined, PlusOutlined } from '@ant-design/icons'
import type { DraftSummary, Suggestion } from '@faber/sdk'
import { Button, Segmented } from 'antd'
import { useState } from 'react'
import { DraftList } from '../../shared/artifacts/DraftList'
import page from '../../shared/Page.module.css'
import styles from './Extensions.module.css'

interface Props {
  commands: Suggestion[]
  drafts: DraftSummary[]
  onChoose(name: string): void
  onOpenDraft(id: string): void
}

export function Extensions({ commands, drafts, onChoose, onOpenDraft }: Props) {
  const [kind, setKind] = useState<'skill' | 'plugin'>('skill')
  const skill = kind === 'skill'
  const command = `/${kind} create`
  const allowed = commands.some((c) => c.name === command)
  const files = drafts.filter((d) => d.kind === kind)
  return (
    <section className={page.page}>
      <h1>插件与技能</h1>
      <Segmented
        options={[
          { value: 'skill', label: '技能' },
          { value: 'plugin', label: '插件' },
        ]}
        value={kind}
        onChange={setKind}
      />
      <div className={styles.creator}>
        <i>{skill ? <BulbOutlined /> : <ApiOutlined />}</i>
        <div>
          <strong>{skill ? '技能创建助手' : '插件创建助手'}</strong>
          <small>
            {skill ? '用模板起草 SKILL.md，描述使用场景和步骤。' : '生成不申请权限的 plugin.json 清单。'}
          </small>
        </div>
        <Button type="primary" icon={<PlusOutlined />} disabled={!allowed} onClick={() => onChoose(command)}>
          开始创建
        </Button>
      </div>
      <h2>
        我的草稿 <small>{files.length}</small>
      </h2>
      <p className={page.quiet}>在聊天或定时任务中生成。修订仅保存在当前存储中，不会安装或启用扩展。</p>
      <DraftList drafts={files} onOpenDraft={onOpenDraft} />
      {!files.length && <p className={page.empty}>还没有{skill ? '技能' : '插件'}草稿</p>}
    </section>
  )
}
