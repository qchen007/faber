import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import {
  capabilityNames,
  type ModelConnection,
  type ModelDefinition,
  type ProviderId,
  protocols,
  providers,
  usable,
} from '@faber/sdk'
import { Alert, App, Button, Empty, Input, Select, Switch, Tag } from 'antd'
import { useState } from 'react'
import type { ModelController } from '../../../state/use-models'
import { ModelDrawer } from './ModelDrawer'
import styles from './Models.module.css'
import { ProviderForm } from './ProviderForm'

const providerIds = Object.keys(providers) as ProviderId[]
const keyLabels = {
  saved: '凭据已加密',
  none: '未配置凭据',
  session: '凭据仅本次有效',
  unavailable: '请重新输入凭据',
}

function DefaultModel({ controller }: { controller: ModelController }) {
  const { catalog, busy, execute, selected } = controller
  const options = catalog.connections.flatMap((c) =>
    c.models
      .filter((m) => usable(c, m))
      .map((m) => ({
        label: `${m.displayName} · ${c.name}`,
        value: m.id,
      })),
  )
  return (
    <section className={styles.default}>
      <div>
        <strong>默认对话模型</strong>
        <small>
          {selected?.ready
            ? '跟随默认的聊天使用此模型，发送历史需单独授权。'
            : '启用文本模型后可在这里选择。'}
        </small>
      </div>
      <Select
        aria-label="默认对话模型"
        virtual={false}
        disabled={busy}
        showSearch={{ optionFilterProp: 'label' }}
        value={selected?.ready ? catalog.defaultId : ''}
        options={[{ value: '', label: '仅使用本地命令' }, ...options]}
        onChange={(modelId) => execute({ type: 'setDefault', modelId: modelId || null })}
      />
    </section>
  )
}

function ModelList({
  connection: c,
  controller,
}: {
  connection: ModelConnection
  controller: ModelController
}) {
  const { busy, execute, catalog } = controller
  const [editing, setEditing] = useState<ModelDefinition | 'new'>()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const { modal } = App.useApp()
  const ref = { id: c.id, revision: c.revision }
  const models = c.models.filter((m) =>
    [m.modelId, m.displayName].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())),
  )
  function toggle(model: ModelDefinition, enabled: boolean) {
    const save = () => execute({ type: 'saveModel', ...ref, model: { ...model, enabled } })
    if (!enabled && model.id === catalog.defaultId)
      modal.confirm({ title: '停用默认模型？', content: '将切回本地命令模式。', onOk: save })
    else void save()
  }
  return (
    <>
      <div className={styles.bar}>
        <strong>模型列表 · {c.models.length}</strong>
        <Button
          type="text"
          size="small"
          disabled={busy}
          icon={<SyncOutlined />}
          onClick={() => execute({ type: 'discover', ...ref })}
        >
          获取模型
        </Button>
        <Button size="small" disabled={busy} icon={<PlusOutlined />} onClick={() => setEditing('new')}>
          添加模型
        </Button>
      </div>
      {c.models.length > 5 && (
        <Input.Search
          aria-label="搜索模型"
          placeholder="搜索模型名称或 ID"
          allowClear
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setLimit(30)
          }}
        />
      )}
      {!models.length && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={c.models.length ? '没有匹配的模型' : '获取服务商列表，或手动添加模型 ID。'}
        />
      )}
      {models.slice(0, limit).map((model) => (
        <div className={styles.model} key={model.id}>
          <Switch
            size="small"
            aria-label={`启用模型 ${model.modelId}`}
            disabled={busy}
            checked={model.enabled}
            onChange={(enabled) => toggle(model, enabled)}
          />
          <div>
            <strong>{model.displayName}</strong>
            {catalog.defaultId === model.id && <Tag color="processing">默认</Tag>}
            {model.displayName !== model.modelId && <small>{model.modelId}</small>}
            <small>
              {Object.entries(model.capabilities)
                .filter(([, enabled]) => enabled)
                .map(([name]) => capabilityNames[name as keyof typeof capabilityNames])
                .join(' · ')}
            </small>
          </div>
          <Button
            type="text"
            aria-label={`配置模型 ${model.modelId}`}
            icon={<EditOutlined />}
            onClick={() => setEditing(model)}
          />
        </div>
      ))}
      {models.length > limit && (
        <Button type="link" onClick={() => setLimit(limit + 30)}>
          显示更多
        </Button>
      )}
      {editing && (
        <ModelDrawer
          connection={c}
          controller={controller}
          model={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  )
}

export function Models({ controller }: { controller: ModelController }) {
  const { catalog, busy, execute, error, refresh } = controller
  const [selected, select] = useState<string>()
  const [editing, edit] = useState<{ provider: ProviderId; connection?: ModelConnection }>()
  const [query, setQuery] = useState('')
  const { modal } = App.useApp()
  const connections = catalog.connections
  const c =
    connections.find((item) => item.id === selected) ??
    connections.find((item) => item.id === controller.selected?.connection.id) ??
    connections[0]
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const actions = c && { id: c.id, revision: c.revision }
  const presets = providerIds.filter((id) => matches(providers[id].name))
  const search = (
    <Input
      className={styles.search}
      prefix={<SearchOutlined aria-hidden />}
      aria-label="搜索服务商"
      placeholder="搜索服务商"
      allowClear
      value={query}
      onChange={(e) => setQuery(e.target.value)}
    />
  )
  return (
    <div className={styles.models}>
      {(error || catalog.warning) && (
        <Alert
          showIcon
          type="warning"
          title={error || catalog.warning}
          action={<Button onClick={refresh}>刷新</Button>}
        />
      )}
      {controller.selected && !controller.selected.ready && (
        <Alert type="warning" title="默认模型暂时不可用，请检查连接凭据或选择其他模型。" />
      )}
      <DefaultModel controller={controller} />
      <div className={styles.bar}>
        <h2>服务商</h2>
        {!c && search}
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={busy}
          onClick={() => edit({ provider: 'custom' })}
        >
          添加连接
        </Button>
      </div>
      <div className={c ? styles.columns : undefined}>
        <div className={c ? styles.providers : styles.presets}>
          {c && search}
          {connections
            .filter((item) => matches(item.name))
            .map((item) => (
              <button
                type="button"
                className="plain"
                key={item.id}
                aria-pressed={c?.id === item.id}
                onClick={() => select(item.id)}
              >
                <i data-on={item.enabled || undefined} />
                <span>{item.name}</span>
              </button>
            ))}
          {c && <small>快速添加</small>}
          {presets.map((id) => {
            const preset = providers[id]
            return (
              <button
                type="button"
                key={id}
                className="plain"
                aria-label={preset.name}
                disabled={busy}
                onClick={() => edit({ provider: id })}
              >
                <PlusOutlined aria-hidden />
                <span>
                  {preset.name}
                  {!c && (
                    <small>
                      {id === 'custom'
                        ? '兼容接口或本地服务'
                        : preset.urls.map((url) => new URL(url).hostname).join(' · ')}
                    </small>
                  )}
                </span>
              </button>
            )
          })}
        </div>
        {c && actions ? (
          <div className={styles.details}>
            <div className={styles.bar}>
              <strong>{c.name}</strong>
              <Switch
                aria-label="启用连接"
                checked={c.enabled}
                disabled={busy}
                onChange={(enabled) => {
                  const { name, providerId, baseUrl, protocol, id, revision } = c
                  const save = () =>
                    execute({
                      type: 'saveConnection',
                      connection: { name, providerId, baseUrl, protocol, id, enabled },
                      revision,
                    })
                  if (!enabled && controller.selected?.connection.id === id)
                    modal.confirm({
                      title: '停用默认模型所在的连接？',
                      content: '将切回本地命令模式并撤销此连接的授权。',
                      onOk: save,
                    })
                  else void save()
                }}
              />
              <Button
                type="text"
                icon={<EditOutlined />}
                aria-label="编辑连接"
                onClick={() => edit({ provider: c.providerId, connection: c })}
              />
              <Button
                type="text"
                icon={<DeleteOutlined />}
                aria-label="删除连接"
                disabled={busy}
                onClick={() =>
                  modal.confirm({
                    title: '删除连接？',
                    content: '将移除该连接、凭据和全部模型配置，聊天记录保留。',
                    okText: '删除',
                    okButtonProps: { danger: true },
                    onOk: () => execute({ type: 'deleteConnection', ...actions }),
                  })
                }
              />
            </div>
            <small>
              {providers[c.providerId].name} · {protocols[c.protocol]}
            </small>
            <small>{c.baseUrl}</small>
            <div className={styles.security}>
              <span>
                <SafetyCertificateOutlined /> {keyLabels[c.credential]}
              </span>
              {c.historyApproved && <span>已授权会话历史 · 退出失效</span>}
              {(c.approved || c.historyApproved) && (
                <Button size="small" type="link" onClick={() => execute({ type: 'revoke', ...actions })}>
                  撤销聊天授权
                </Button>
              )}
            </div>
            <Button
              loading={busy}
              onClick={() => {
                const { id, name, providerId, protocol, baseUrl, enabled, revision } = c
                void execute({
                  type: 'test',
                  connection: { id, name, providerId, protocol, baseUrl, enabled },
                  revision,
                })
              }}
            >
              测试连接
            </Button>
            <ModelList key={c.id} connection={c} controller={controller} />
          </div>
        ) : !presets.length ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的服务商" />
        ) : (
          <small className={styles.hint}>
            选择服务商并保存连接后，可获取或手动添加模型。启用文本模型后即可设为默认对话模型。
          </small>
        )}
      </div>
      {editing && (
        <ProviderForm
          {...editing}
          controller={controller}
          onClose={(id) => {
            if (id) {
              select(id)
              setQuery('')
            }
            edit(undefined)
          }}
        />
      )}
    </div>
  )
}
