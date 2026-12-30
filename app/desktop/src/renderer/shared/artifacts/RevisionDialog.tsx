import { changedLines } from '@faber/artifacts'
import { isActive, RequestError, type Revision } from '@faber/sdk'
import { Button, Input, Modal, Select, Spin } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { client } from '../../state/client'
import styles from './RevisionDialog.module.css'

interface Props {
  artifactId: string
  onSaved(): void
  onClose(): void
}

export function RevisionDialog({ artifactId, onClose, onSaved }: Props) {
  const [versions, setVersions] = useState<Revision[]>([])
  const [selected, setSelected] = useState<string>()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)

  const showLatest = useCallback((next: Revision[], keepText = false) => {
    const head = next.at(-1)
    if (!head) throw new Error('缺少草稿版本')
    setVersions(next)
    setSelected(head.revisionId)
    if (!keepText) setText(head.content)
    setConflict(false)
    setError('')
  }, [])

  const read = useCallback(async () => {
    setError('')
    try {
      showLatest(await client.revisions(artifactId))
    } catch {
      setError('无法读取草稿，请重试。')
    }
  }, [artifactId, showLatest])

  useEffect(() => {
    void read()
  }, [read])

  const index = versions.findIndex((item) => item.revisionId === selected)
  const current = versions[index]
  const latest = versions.at(-1)
  const dirty = !!current && text !== current.content
  const base = dirty ? current : versions[index - 1]
  const diff = base && changedLines(base.content, text)
  const canClose = !saving && !dirty

  const [exportStatus, setExportStatus] = useState('')
  async function exportSelected() {
    if (!current || dirty || saving) return
    setSaving(true)
    setExportStatus('请选择导出目标并确认')
    try {
      let { run } = await client.exportRevision(artifactId, current.revisionId)
      while (isActive(run.status)) {
        await new Promise((resolve) => setTimeout(resolve, 350))
        run = (await client.read(run.runId)).run
      }
      setExportStatus(run.text)
      onSaved()
    } catch {
      setExportStatus('导出结果未确认，请先核对目标文件。')
    } finally {
      setSaving(false)
    }
  }

  async function save() {
    if (!latest || !text.trim() || text === latest.content || saving || conflict) return
    setSaving(true)
    try {
      showLatest(await client.revise(artifactId, latest.revisionId, text))
      onSaved()
    } catch (cause) {
      if (cause instanceof RequestError && cause.code === 'CONFLICT') {
        setConflict(true)
        setError('草稿已更新。请对比最新版本后再保存，你的内容已保留。')
      } else setError(cause instanceof RequestError ? cause.message : '保存失败，请核对最新版本。')
    } finally {
      setSaving(false)
    }
  }

  async function compareLatest() {
    setSaving(true)
    try {
      showLatest(await client.revisions(artifactId), true)
    } catch {
      setError('暂时无法读取最新版本，你的内容已保留。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={
        current
          ? current.kind === 'document'
            ? '文档草稿'
            : current.kind === 'skill'
              ? 'SKILL.md'
              : 'plugin.json'
          : '草稿'
      }
      width={720}
      onCancel={onClose}
      closable={canClose}
      keyboard={canClose}
      mask={{ closable: canClose }}
      footer={
        <>
          <Button onClick={onClose} aria-label={dirty ? '放弃修改' : '关闭草稿'} disabled={saving}>
            {dirty ? '放弃修改' : '关闭'}
          </Button>
          <Button onClick={exportSelected} disabled={!current || saving || dirty}>
            导出所选版本
          </Button>
          {conflict ? (
            <Button type="primary" loading={saving} onClick={compareLatest}>
              对比最新版本
            </Button>
          ) : (
            <Button
              type="primary"
              loading={saving}
              onClick={save}
              disabled={!text.trim() || text === latest?.content}
            >
              {current === latest ? '保存新版本' : '恢复为新版本'}
            </Button>
          )}
        </>
      }
    >
      {exportStatus && <p role="status">{exportStatus}</p>}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {!current &&
        (error ? (
          <Button onClick={read}>重新读取</Button>
        ) : (
          <div role="status">
            <Spin size="small" /> 正在读取草稿…
          </div>
        ))}
      {current && (
        <div className={styles.revision}>
          <Select
            aria-label="草稿版本"
            virtual={false}
            value={selected}
            disabled={dirty || saving || conflict}
            options={versions.map(({ version, createdAt, revisionId }) => ({
              label: `版本 ${version} · ${new Date(createdAt).toLocaleString()}`,
              value: revisionId,
            }))}
            onChange={(id) => {
              const next = versions.find((item) => item.revisionId === id)
              if (!next) return
              setSelected(id)
              setText(next.content)
              setError('')
            }}
          />
          {!!current.citations?.length && (
            <div>
              {current.citations.map((c, index) => (
                <Button
                  size="small"
                  key={index}
                  onClick={async () => {
                    const text = await client.verifyCitation?.({
                      artifactId,
                      revisionId: current.revisionId,
                      index,
                    })
                    if (text)
                      Modal.info({
                        title: '本地引用核对',
                        content: (
                          <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflow: 'auto' }}>
                            {text}
                          </pre>
                        ),
                      })
                  }}
                >
                  {c.source}:{c.startLine}–{c.endLine}
                  {c.review ? ' · 待复核' : ''}
                </Button>
              ))}
            </div>
          )}
          <Input.TextArea
            aria-label="草稿内容"
            value={text}
            maxLength={64000}
            readOnly={current !== latest || saving}
            onChange={(event) => setText(event.target.value)}
            autoSize={{ minRows: 6, maxRows: 12 }}
          />
          {diff && (
            <div className={styles.diff}>
              <small>
                相对版本 {base.version}，从第 {diff.line} 行起
              </small>
              {diff.removed.length > 0 && (
                <section aria-label="删除" className={styles.removed}>
                  <strong>删除</strong>
                  <pre>{diff.removed.join('\n')}</pre>
                </section>
              )}
              {diff.added.length > 0 && (
                <section aria-label="新增" className={styles.added}>
                  <strong>新增</strong>
                  <pre>{diff.added.join('\n')}</pre>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
