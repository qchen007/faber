import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { discover, ProviderError } from '@faber/adapters/models'
import {
  connectionFields,
  createModel,
  modelCatalog,
  modelDefinition,
  modelLimits,
  normalizeEndpoint,
  parameterError,
  providers,
  selectedModel,
  usable,
  type ConnectionFields,
  type ModelCatalog,
  type ModelRef,
} from '@faber/runtime/domain'
import type { ModelCommand, ModelResponse } from '@faber/protocol'
import type { Vault } from '../credentials/vault'

const record = connectionFields.extend({
  revision: z.int().positive(),
  models: z.array(modelDefinition).max(2000),
  ref: z.uuid().optional(),
  sessionOnly: z.boolean(),
  approvedFor: z.string().optional(),
})
type Record = z.infer<typeof record>
const document = z.strictObject({
  version: z.literal(1),
  connections: z.array(record).max(100),
  defaultId: z.uuid().nullable(),
})
type Document = z.infer<typeof document>
type Credentials = Pick<Vault, 'available' | 'save' | 'read' | 'remove'>
const stale = '配置已变化，请重新打开模型设置。'
const missing = '此连接的 API Key 不可用，请重新配置。'

function target(c: ConnectionFields) {
  return [c.id, c.providerId, c.protocol, normalizeEndpoint(c.baseUrl)].join('|')
}

function validate(c: ConnectionFields) {
  if (!(providers[c.providerId].protocols as readonly string[]).includes(c.protocol)) {
    throw new ProviderError('服务商不支持所选协议。')
  }
  c.baseUrl = normalizeEndpoint(c.baseUrl)
}

export class ModelsStore {
  private data: Document = { version: 1, connections: [], defaultId: null }
  private pending: Promise<unknown> = Promise.resolve()
  private unavailable = new Set<string>()
  private readOnly = false
  private warning?: string
  private readonly file: string

  constructor(
    directory: string,
    private vault: Credentials,
  ) {
    this.file = join(directory, 'models.json')
  }

  async load() {
    try {
      const data = document.parse(JSON.parse(await readFile(this.file, 'utf8')))
      for (const connection of data.connections) {
        validate(connection)
        if (connection.ref) {
          try {
            await this.key(connection)
          } catch {
            this.unavailable.add(connection.ref)
          }
        }
      }
      this.data = data
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.readOnly = true
        this.warning = '模型配置损坏或版本不受支持，已保留原文件。请检查用户数据目录中的 models.json。'
      }
    }
  }

  view(): ModelCatalog {
    return modelCatalog.parse({
      defaultId: this.data.defaultId,
      warning: this.warning,
      canEncrypt: this.vault.available,
      connections: this.data.connections.map(({ ref, sessionOnly, approvedFor, ...c }) => ({
        ...c,
        approved: approvedFor === target(c),
        credential: !ref
          ? 'none'
          : this.unavailable.has(ref)
            ? 'unavailable'
            : sessionOnly
              ? 'session'
              : 'saved',
      })),
    })
  }

  selection(): ModelRef | undefined {
    const active = selectedModel(this.view())
    if (!active?.ready) return
    const { model, connection } = active
    return {
      id: model.id,
      connectionId: connection.id,
      revision: connection.revision,
      name: model.displayName,
    }
  }

  routes() {
    const catalog = this.view()
    return {
      defaultId: catalog.defaultId,
      routes: catalog.connections.flatMap(c => c.models.filter(m => usable(c, m)).map(m => ({
        ref: { id: m.id, connectionId: c.id, revision: c.revision, name: m.displayName },
        ...modelLimits(m),
        tools:c.protocol === 'chat' && m.capabilities.tools,
      }))),
    }
  }

  resolve(ref: ModelRef) {
    const connection = this.data.connections.find((c) => c.id === ref.connectionId)
    const model = connection?.models.find((m) => m.id === ref.id)
    if (
      !connection ||
      !model ||
      !connection.enabled ||
      !model.enabled ||
      !model.capabilities.text ||
      connection.revision !== ref.revision
    ) {
      throw new ProviderError('原模型已停用或配置已变化，请确认目标后重新发送。')
    }
    return { connection, model, approved: connection.approvedFor === target(connection) }
  }

  async key(connection: Record) {
    if (!connection.ref) {
      if (connection.providerId === 'custom') return
      throw new ProviderError(missing)
    }
    try {
      return await this.vault.read(connection.ref, target(connection), connection.sessionOnly)
    } catch {
      throw new ProviderError(missing)
    }
  }

  private serialize<T>(op: () => Promise<T>) {
    const result = this.pending.then(op)
    this.pending = result.catch(() => {})
    return result
  }

  remember(ref: ModelRef) {
    return this.serialize(async () => {
      const { connection } = this.resolve(ref)
      const data = structuredClone(this.data)
      const item = data.connections.find((c) => c.id === connection.id)
      if (!item) throw new ProviderError(stale)
      item.approvedFor = target(item)
      await this.commit(data)
    })
  }

  private async commit(next: Document) {
    if (this.readOnly) throw new ProviderError(this.warning)
    const data = document.parse(next)
    const tmp = this.file + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(tmp, JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 })
      await rename(tmp, this.file)
      this.data = data
    } finally {
      await rm(tmp, { force: true }).catch(() => {})
    }
  }

  async request(command: ModelCommand): Promise<ModelResponse> {
    try {
      if (command.type === 'list') return { kind: 'catalog', catalog: this.view() }
      if (command.type === 'progress') throw new ProviderError('不支持此操作。')
      if (command.type === 'test') {
        const { connection: c, key } = command
        validate(c)
        const old = this.data.connections.find((item) => item.id === c.id)
        if ((old?.revision ?? 0) !== command.revision) throw new ProviderError(stale)
        if (key === undefined && old?.ref && target(old) !== target(c))
          throw new ProviderError('目标变化后必须重新输入凭据。')
        const secret = key === undefined && old ? await this.key(old) : (key ?? undefined)
        if (!secret && c.providerId !== 'custom') throw new ProviderError(missing)
        const ids = await discover(c, secret)
        return {
          kind: 'catalog',
          catalog: this.view(),
          message: '模型列表接口可用，共 ' + ids.length + ' 个模型。',
        }
      }
      let ids: string[] | undefined
      if (command.type === 'discover') {
        const c = this.data.connections.find((item) => item.id === command.id)
        if (!c || c.revision !== command.revision) throw new ProviderError(stale)
        ids = await discover(c, await this.key(c))
      }
      return await this.serialize(async () => {
        const data = structuredClone(this.data)
        let message: string | undefined
        let oldRef: string | undefined
        let newRef: string | undefined
        if (command.type === 'saveConnection') {
          const { connection: fields, key } = command
          validate(fields)
          const old = data.connections.find((c) => c.id === fields.id)
          if ((old?.revision ?? 0) !== command.revision) throw new ProviderError(stale)
          const same = old && target(fields) === target(old)
          if (old?.ref && !same && key === undefined)
            throw new ProviderError('修改服务地址或协议后，请重新输入或清除 API Key。')
          if (key && (fields.baseUrl.includes(key) || fields.name.includes(key)))
            throw new ProviderError('连接名称或地址不能包含 API Key。')
          if (key && !this.vault.available && !command.sessionOnly)
            throw new ProviderError('安全存储不可用，请选择仅本次使用。')
          if (key) newRef = await this.vault.save(target(fields), key, !!command.sessionOnly)
          if (key !== undefined) oldRef = old?.ref
          const next: Record = {
            ...fields,
            revision: command.revision + 1,
            models: same ? old.models : [],
            approvedFor: same && key === undefined && fields.enabled ? old.approvedFor : undefined,
            sessionOnly: key === undefined ? !!old?.sessionOnly : !!key && !!command.sessionOnly,
            ref: key === undefined ? old?.ref : newRef,
          }
          if (old) Object.assign(old, next)
          else data.connections.push(next)
          if (old && !same) message = '连接目标已变化，请重新获取或添加模型。'
        } else if (command.type === 'setDefault') {
          if (
            command.modelId &&
            !this.view().connections.some((c) =>
              c.models.some((m) => m.id === command.modelId && usable(c, m)),
            )
          ) {
            throw new ProviderError('请选择已配置凭据且启用的文本模型。')
          }
          data.defaultId = command.modelId
        } else {
          const c = data.connections.find((item) => item.id === command.id)
          if (!c || c.revision !== command.revision) throw new ProviderError(stale)
          if (command.type === 'deleteConnection') {
            oldRef = c.ref
            data.connections = data.connections.filter((item) => item !== c)
          } else if (command.type === 'revoke') c.approvedFor = undefined
          else if (command.type === 'discover') {
            const existing = new Set(c.models.map((m) => m.modelId))
            const added = (ids ?? []).filter((id) => !existing.has(id)).slice(0, 2000 - c.models.length)
            c.models.push(...added.map((id) => createModel(id, 'discovered')))
            message = '新增 ' + added.length + ' 个模型，已有配置已保留。请启用需要的模型。'
          } else if (command.type === 'saveModel') {
            const m = command.model
            if (
              data.connections.some((item) => item !== c && item.models.some((other) => other.id === m.id)) ||
              c.models.some((other) => other.modelId === m.modelId && other.id !== m.id)
            ) {
              throw new ProviderError('此模型已存在。')
            }
            const error = parameterError(c, m)
            if (error) throw new ProviderError(error)
            const old = c.models.find((item) => item.id === m.id)
            if (old) Object.assign(old, m)
            else c.models.push(m)
          } else c.models = c.models.filter((m) => m.id !== command.modelId)
          if (command.type !== 'discover') c.revision++
        }
        if (
          !data.connections.some(
            (c) =>
              c.enabled &&
              (c.ref || c.providerId === 'custom') &&
              c.models.some((m) => m.id === data.defaultId && m.enabled && m.capabilities.text),
          )
        ) {
          if (data.defaultId) message = '原默认模型已不可用，已切回本地命令模式。'
          data.defaultId = null
        }
        try {
          await this.commit(data)
        } catch (error) {
          if (newRef) await this.vault.remove(newRef)
          throw error
        }
        if (oldRef) {
          this.unavailable.delete(oldRef)
          await this.vault.remove(oldRef).catch(() => {
            this.warning = '旧凭据已解除关联，但未能移除加密副本。'
          })
        }
        return { kind: 'catalog' as const, catalog: this.view(), message }
      })
    } catch (cause) {
      return {
        kind: 'error',
        message:
          cause instanceof ProviderError ? cause.message : '无法保存或读取模型配置，请检查字段和本机存储。',
      }
    }
  }
}
