import { useEffect, useState } from 'react'
import { Button, Input, Modal, Select } from 'antd'
import { changedLines } from '@faber/artifacts'
import { RequestError, type Revision } from '@faber/sdk'
import { client } from '../../state/client'

interface Props {
  artifactId: string
  saved(): void
  close(): void
}

export function RevisionDialog({ artifactId, close, saved }: Props) {
  const [versions, setVersions] = useState<Revision[]>([])
  const [selected, setSelected] = useState(0)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function showLatest(next: Revision[]) {
    setVersions(next)
    setSelected(next.length - 1)
    setText(next.at(-1)!.content)
  }

  useEffect(() => {
    let disposed = false
    client.revisions(artifactId).then(items => {
      if (!disposed) showLatest(items)
    }).catch(() => { if (!disposed) setError('无法读取草稿，请重新打开。') })
    return () => { disposed = true }
  }, [artifactId])

  const current = versions[selected]
  const latest = versions.at(-1)
  const dirty = !!current && text !== current.content
  const base = dirty ? current : versions[selected - 1]
  const diff = base && changedLines(base.content, text)

  async function save() {
    if (!latest || !text.trim() || text === latest.content || saving) return
    setSaving(true)
    setError('')
    try {
      showLatest(await client.revise(artifactId, latest.revisionId, text))
      saved()
    } catch (cause) {
      setError(cause instanceof RequestError ? cause.message : '保存失败，请核对最新版本。')
    } finally {
      setSaving(false)
    }
  }

  return <Modal open title={current ? (current.kind === 'skill' ? 'SKILL.md' : 'plugin.json') : '草稿'}
    width={720} onCancel={close} closable={!saving && !dirty} keyboard={!saving && !dirty} mask={{ closable: !dirty && !saving }}
    footer={<>
      <Button onClick={close} aria-label={dirty ? '放弃修改' : '关闭草稿'} disabled={saving}>{dirty ? '放弃修改' : '关闭'}</Button>
      <Button type="primary" loading={saving} onClick={save} disabled={!text.trim() || text === latest?.content}>
        {current === latest ? '保存新版本' : '恢复为新版本'}
      </Button>
    </>}>
    {error && <p role="alert" className="error">{error}</p>}
    {current && <div className="revision">
      <Select aria-label="草稿版本" value={selected} disabled={dirty || saving}
        options={versions.map(({ version, createdAt }, index) => ({
          label: '版本 ' + version + ' · ' + new Date(createdAt).toLocaleString(), value: index,
        }))}
        onChange={index => { setSelected(index); setText(versions[index]!.content) }} />
      <Input.TextArea aria-label="草稿内容" value={text} maxLength={64000} readOnly={current !== latest || saving}
        onChange={event => setText(event.target.value)} autoSize={{ minRows: 6, maxRows: 12 }} />
      {diff && <div className="diff">
        <small>相对版本 {base.version}，从第 {diff.line} 行起</small>
        {diff.removed.length > 0 && <pre className="removed">{diff.removed.join('\n')}</pre>}
        {diff.added.length > 0 && <pre className="added">{diff.added.join('\n')}</pre>}
      </div>}
    </div>}
  </Modal>
}
