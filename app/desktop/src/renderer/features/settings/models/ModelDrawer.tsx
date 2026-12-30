import {
  capabilityNames,
  createModel,
  type ModelConnection,
  type ModelDefinition,
  type ModelParameters,
  parameterError,
  parameterRules,
} from '@faber/sdk'
import {
  Alert,
  App,
  Button,
  Checkbox,
  Collapse,
  Drawer,
  Input,
  InputNumber,
  Select,
  Slider,
  Switch,
} from 'antd'
import { type ReactNode, useState } from 'react'
import type { ModelController } from '../../../state/use-models'
import styles from './Models.module.css'

type Key = keyof ModelParameters
const labels: Record<Key, string> = {
  temperature: '温度 Temperature',
  maxOutputTokens: '最大输出 Token',
  streaming: '流式输出',
  topP: 'Top P',
  topK: 'Top K',
  frequencyPenalty: '频率惩罚',
  presencePenalty: '存在惩罚',
  repetitionPenalty: '重复惩罚',
  seed: '随机种子',
  stopSequences: '停止序列',
  thinkingMode: '思考模式',
  reasoningEffort: '思考强度',
  thinkingBudget: '思考预算',
}
const choices: Record<string, string> = {
  enabled: '开启',
  disabled: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
}
const advanced: Key[] = [
  'topP',
  'topK',
  'frequencyPenalty',
  'presencePenalty',
  'repetitionPenalty',
  'seed',
  'stopSequences',
]
const keys = Object.keys(capabilityNames) as (keyof typeof capabilityNames)[]

export function ModelDrawer({
  connection,
  controller,
  model,
  onClose,
}: {
  connection: ModelConnection
  controller: ModelController
  model?: ModelDefinition
  onClose(): void
}) {
  const { modal } = App.useApp()
  const [value, setValue] = useState(() => model ?? createModel(''))
  const [error, setError] = useState('')
  const ref = { id: connection.id, revision: connection.revision }
  const { busy, execute } = controller
  const rules = parameterRules(connection, value)
  const p = value.parameters
  const isDefault = controller.catalog.defaultId === value.id
  function change(patch: Partial<ModelDefinition>) {
    const next = { ...value, ...patch }
    const allowed = parameterRules(connection, next)
    next.parameters = Object.fromEntries(
      Object.entries(next.parameters).filter(([key, entry]) => entry !== undefined && allowed[key as Key]),
    )
    setValue(next)
    setError('')
  }
  function parameter(key: Key, item: ModelParameters[Key]) {
    change({ parameters: { ...p, [key]: item } })
  }
  function field(key: Key) {
    const rule = rules[key]
    if (!rule) return null
    const current = p[key]
    const label = labels[key]
    let control: ReactNode
    if (key === 'streaming')
      control = (
        <Switch aria-label={label} checked={p.streaming !== false} onChange={(v) => parameter(key, v)} />
      )
    else if (key === 'stopSequences')
      control = (
        <Select
          mode="tags"
          aria-label={label}
          placeholder="默认，按回车添加"
          maxCount={4}
          value={p.stopSequences ?? []}
          onChange={(v) => parameter(key, v.length ? v : undefined)}
          allowClear
        />
      )
    else if (rule === true) return null
    else if ('min' in rule) {
      const number = typeof current === 'number' ? current : null
      control = (
        <div className={styles.number}>
          {key === 'temperature' && (
            <Slider
              ariaLabelForHandle="温度滑块"
              {...rule}
              value={number ?? (rule.min + rule.max) / 2}
              onChange={(v) => parameter(key, v)}
            />
          )}
          <InputNumber
            aria-label={label}
            placeholder="默认"
            value={number}
            {...rule}
            precision={rule.step === 1 ? 0 : 2}
            onChange={(v) => parameter(key, v ?? undefined)}
          />
        </div>
      )
    } else
      control = (
        <Select
          aria-label={label}
          virtual={false}
          value={typeof current === 'string' ? current : ''}
          options={[
            { label: '自动', value: '' },
            ...rule.map((option) => ({ label: choices[option], value: option })),
          ]}
          onChange={(v) =>
            parameter(
              key,
              (v || undefined) as ModelParameters['thinkingMode'] | ModelParameters['reasoningEffort'],
            )
          }
        />
      )
    return (
      <div className={styles.field} key={key}>
        <div>
          {label}
          {current !== undefined && (
            <Button
              size="small"
              type="link"
              aria-label={`重置${label}`}
              onClick={() => parameter(key, undefined)}
            >
              重置
            </Button>
          )}
        </div>
        {control}
      </div>
    )
  }
  async function save() {
    const modelId = value.modelId.trim()
    if (!/^[\w][\w.:@/+-]*$/.test(modelId) || modelId.includes('..')) return setError('请输入有效的模型 ID。')
    const message = parameterError(connection, value)
    if (message) return setError(message)
    const next = { ...value, modelId, displayName: value.displayName.trim() || modelId.slice(0, 128) }
    if (await execute({ type: 'saveModel', ...ref, model: next })) onClose()
  }
  return (
    <Drawer
      open
      title={model ? '模型设置' : '添加模型'}
      size={520}
      onClose={onClose}
      keyboard={!busy}
      mask={{ closable: false }}
      footer={
        <div className={styles.footer}>
          {model && (
            <Button
              danger
              disabled={busy}
              onClick={() =>
                modal.confirm({
                  title: '移除模型？',
                  content: isDefault
                    ? '此模型是默认模型，移除后将切回本地命令模式。'
                    : '只移除此连接中的配置。',
                  okText: '移除',
                  onOk: async () => {
                    if (await execute({ type: 'deleteModel', ...ref, modelId: value.id })) onClose()
                  },
                })
              }
            >
              移除模型
            </Button>
          )}
          <Button disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button type="primary" loading={busy} onClick={save}>
            保存模型
          </Button>
        </div>
      }
    >
      <div className={styles.form}>
        <div>
          模型 ID
          <Input
            aria-label="模型 ID"
            value={value.modelId}
            disabled={!!model}
            placeholder="服务商提供的完整模型 ID"
            maxLength={256}
            onChange={(e) => {
              const id = e.target.value
              const inferred = createModel(id)
              change({
                modelId: id,
                capabilities: inferred.capabilities,
                displayName: value.displayName === value.modelId ? inferred.displayName : value.displayName,
              })
            }}
          />
        </div>
        <div>
          显示名称
          <Input
            aria-label="显示名称"
            value={value.displayName}
            maxLength={128}
            placeholder="默认为模型 ID"
            onChange={(e) => change({ displayName: e.target.value })}
          />
        </div>
        <div className={styles.line}>
          启用模型
          <Switch
            aria-label="启用此模型"
            checked={value.enabled}
            onChange={(enabled) => change({ enabled })}
          />
        </div>
        {isDefault && (!value.enabled || !value.capabilities.text) && (
          <Alert type="warning" title="保存后将切回本地命令模式。" />
        )}
        <strong>模型能力</strong>
        <div className={styles.capabilities}>
          {keys.map((key) => (
            <Checkbox
              key={key}
              checked={value.capabilities[key]}
              onChange={(event) =>
                change({ capabilities: { ...value.capabilities, [key]: event.target.checked } })
              }
            >
              {capabilityNames[key]}
            </Checkbox>
          ))}
        </div>
        <small>请按服务商说明核对能力。当前聊天仅发送文本，关闭能力时会清除相关参数。</small>
        <div className={styles.grid}>
          <div>
            上下文窗口
            <InputNumber
              aria-label="上下文窗口"
              min={1}
              max={100000000}
              precision={0}
              value={value.contextWindow ?? null}
              placeholder="未知"
              onChange={(v) => change({ contextWindow: v ?? undefined })}
            />
          </div>
          <div>
            模型输出上限
            <InputNumber
              aria-label="模型输出上限"
              min={1}
              max={1000000}
              precision={0}
              value={value.maxOutput ?? null}
              placeholder="未知"
              onChange={(v) => change({ maxOutput: v ?? undefined })}
            />
          </div>
        </div>
        <div className={styles.line}>
          <strong>生成参数</strong>
          <Button type="link" size="small" onClick={() => change({ parameters: {} })}>
            恢复默认参数
          </Button>
        </div>
        {field('streaming')}
        {field('maxOutputTokens')}
        {field('temperature')}
        {value.capabilities.reasoning && <strong>深度思考</strong>}
        {field('thinkingMode')}
        {field('reasoningEffort')}
        {field('thinkingBudget')}
        {advanced.some((key) => rules[key]) && (
          <Collapse
            items={[
              {
                key: 'advanced',
                label: '高级采样参数',
                children: <div className={styles.form}>{advanced.map(field)}</div>,
              },
            ]}
          />
        )}
        <small>
          未填上下文窗口时按 8192 Tokens
          估算。最大输出留空时自动预留，其他可选参数留空使用服务商默认值。温度与 Top P 通常只调整一项。
        </small>
        {(error || parameterError(connection, value)) && (
          <Alert type="error" title={error || parameterError(connection, value)} />
        )}
      </div>
    </Drawer>
  )
}
