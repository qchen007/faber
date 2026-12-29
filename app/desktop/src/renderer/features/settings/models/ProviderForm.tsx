import {
  type ConnectionFields,
  type ModelConnection,
  type ModelProtocol,
  normalizeEndpoint,
  type ProviderId,
  protocols,
  providers,
} from '@faber/sdk'
import { Alert, Button, Checkbox, Input, Modal, Select, Switch } from 'antd'
import { useState } from 'react'
import type { ModelController } from '../../../state/use-models'
import styles from './Models.module.css'

function defaults(providerId: ProviderId, id: string): ConnectionFields {
  const preset = providers[providerId]
  return {
    id,
    providerId,
    name: preset.name,
    protocol: preset.protocols[0],
    baseUrl: preset.urls[0],
    enabled: true,
  }
}

export function ProviderForm({
  provider,
  connection,
  controller,
  onClose,
}: {
  provider: ProviderId
  connection?: ModelConnection
  controller: ModelController
  onClose(id?: string): void
}) {
  const [draft, setDraft] = useState<ConnectionFields>(() => {
    if (!connection) return defaults(provider, crypto.randomUUID())
    const { id, providerId, name, protocol, baseUrl, enabled } = connection
    return { id, providerId, name, protocol, baseUrl, enabled }
  })
  const [secret, setSecret] = useState('')
  const [clear, setClear] = useState(false)
  const [temporary, setTemporary] = useState(false)
  const [error, setError] = useState('')
  const { busy, catalog, execute } = controller
  const hasKey = connection && connection.credential !== 'none'
  const preset = providers[draft.providerId]
  const changed =
    connection &&
    (connection.baseUrl !== draft.baseUrl.trim().replace(/\/+$/, '') ||
      draft.protocol !== connection.protocol)
  function patch(values: Partial<ConnectionFields>) {
    setError('')
    setDraft({ ...draft, ...values })
  }
  async function submit(type: 'test' | 'saveConnection') {
    if (!draft.name.trim()) return setError('请填写连接名称。')
    try {
      normalizeEndpoint(draft.baseUrl)
    } catch {
      return setError('请填写完整 HTTPS 地址，无需查询参数。本机回环地址也支持 HTTP。')
    }
    const key = clear ? null : secret.trim() || undefined
    if (changed && hasKey && key === undefined) return setError('目标变化后，请重新输入或清除 API Key。')
    if (key && !/^[!-~]+$/.test(key)) return setError('API Key 中包含无效字符。')
    if (!key && !clear && !hasKey && draft.providerId !== 'custom') return setError('请填写 API Key。')
    const ok = await execute({
      type,
      connection: draft,
      revision: connection?.revision ?? 0,
      key,
      sessionOnly: temporary,
    })
    if (ok && type === 'saveConnection') {
      setSecret('')
      onClose(draft.id)
    }
  }
  return (
    <Modal
      open
      title={connection ? '编辑连接' : '添加连接'}
      width={540}
      onCancel={() => onClose()}
      closable={!busy}
      mask={{ closable: false }}
      keyboard={!busy}
      footer={
        <div className={styles.footer}>
          <Button disabled={busy} onClick={() => submit('test')}>
            测试连接
          </Button>
          <Button disabled={busy} onClick={() => onClose()}>
            取消
          </Button>
          <Button type="primary" loading={busy} onClick={() => submit('saveConnection')}>
            保存连接
          </Button>
        </div>
      }
    >
      <div className={styles.form}>
        <div className={styles.grid}>
          <div>
            服务商
            <Select
              aria-label="服务商"
              virtual={false}
              disabled={!!connection}
              value={draft.providerId}
              options={Object.entries(providers).map(([value, p]) => ({ value, label: p.name }))}
              onChange={(providerId) => {
                setDraft(defaults(providerId, draft.id))
                setSecret('')
                setClear(false)
                setError('')
              }}
            />
          </div>
          <div>
            连接名称
            <Input
              aria-label="连接名称"
              value={draft.name}
              maxLength={128}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </div>
        </div>
        <div>
          接口协议
          <Select<ModelProtocol>
            aria-label="接口协议"
            virtual={false}
            value={draft.protocol}
            options={preset.protocols.map((value) => ({ value, label: protocols[value] }))}
            onChange={(protocol) => {
              patch({ protocol })
              setSecret('')
            }}
          />
        </div>
        <div>
          服务地址（Base URL）
          {draft.providerId === 'zai' && (
            <div>
              {providers.zai.urls.map((url, index) => (
                <Button
                  key={url}
                  size="small"
                  type="link"
                  onClick={() => {
                    patch({ baseUrl: url })
                    setSecret('')
                  }}
                >
                  {index ? '智谱国内' : 'Z.AI 国际'}
                </Button>
              ))}
            </div>
          )}
          <Input
            aria-label="服务地址"
            placeholder="https://example.com/v1"
            maxLength={512}
            value={draft.baseUrl}
            onChange={(e) => {
              patch({ baseUrl: e.target.value })
              setSecret('')
            }}
          />
        </div>
        <div>
          API Key {draft.providerId === 'custom' ? '（可选）' : ''}
          <Input.Password
            aria-label="API Key"
            autoComplete="new-password"
            disabled={clear}
            value={secret}
            maxLength={4096}
            placeholder={hasKey ? '已有凭据，留空保留，输入新值替换' : '输入访问凭据'}
            onChange={(e) => {
              setSecret(e.target.value)
              setError('')
            }}
          />
        </div>
        {hasKey && (
          <Checkbox
            checked={clear}
            onChange={(e) => {
              setClear(e.target.checked)
              setSecret('')
            }}
          >
            清除已保存的凭据
          </Checkbox>
        )}
        {secret && (
          <Checkbox checked={temporary} onChange={(e) => setTemporary(e.target.checked)}>
            凭据仅本次运行有效
          </Checkbox>
        )}
        {!catalog.canEncrypt && (
          <Alert type="warning" title="系统安全存储不可用。保存新凭据时请选择仅本次运行有效。" />
        )}
        <div className={styles.line}>
          启用连接
          <Switch
            checked={draft.enabled}
            aria-label="启用此连接"
            onChange={(enabled) => patch({ enabled })}
          />
        </div>
        <small>测试会向所填地址请求模型列表，不发送聊天内容。保存的凭据不会在此回显。</small>
        {changed && (
          <Alert showIcon type="warning" title="保存新地址或协议将移除原模型列表、默认绑定和聊天授权。" />
        )}
        {error && <Alert showIcon type="error" title={error} />}
      </div>
    </Modal>
  )
}
