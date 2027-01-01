import { workKey } from '../approvals/workspace-key'
import type { RootGrant } from '@faber/runtime/domain'
import { ResourcePicker } from '../approvals/resource-picker'
import { handlePrivate } from '../approvals/private'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { app, utilityProcess } from 'electron'
import { RunEvents } from '@faber/runtime/events'
import { inferenceRequest, isActive, type InferenceReply, type ModelCommand } from '@faber/protocol'
import type { ModelService } from '../models/service'
import { runEvent, responseEnvelope, type ProtocolCommand, type Response } from '@faber/protocol'

const unavailable = {
  kind: 'error',
  code: 'UNAVAILABLE',
  message: '运行进程不可用，请重新启动 Faber。',
} as const

export function launchRuntime(models: ModelService, retain = false) {
  const resources = new ResourcePicker()
  const persistent =
    process.env.FABER_PERSIST_HISTORY === undefined ? retain : process.env.FABER_PERSIST_HISTORY === '1'
  const database = persistent ? join(app.getPath('userData'), 'history.sqlite') : ':memory:'
  const worker = utilityProcess.fork(join(import.meta.dirname, 'worker.js'), [database])
  const pending = new Map<string, (result: Response) => void>()
  const events = new RunEvents()
  let stopped = false
  const send = (inference: InferenceReply) => {
    if (!stopped) worker.postMessage({ inference })
  }
  send(models.selection())
  if (database !== ':memory:')
    void workKey(app.getPath('userData'))
      .then((key) => {
        if (key && !stopped) worker.postMessage({ workKey: key })
      })
      .catch(() => {})

  worker.on('message', (data) => {
    if (data?.privateRequest) {
      const request = data.privateRequest
      const reply = (result: object) => {
        if (!stopped) worker.postMessage({ privateReply: { id: request.id, ...result } })
      }
      void handlePrivate(request, models.agent, resources).then(
        (value) => reply({ value }),
        () => reply({ error: '操作未完成' }),
      )
      return
    }
    if (data?.inference) {
      const request = inferenceRequest.safeParse(data.inference)
      if (request.success) void models.handle(request.data, send)
      return
    }
    if (data?.event) {
      const event = runEvent.safeParse(data.event)
      if (event.success && !isActive(event.data.status)) {
        models.clear(event.data.runId)
        resources.clear(event.data.runId)
      }
      if (event.success) events.publish(event.data)
      return
    }
    const reply = responseEnvelope.safeParse(data)
    if (reply.success) pending.get(reply.data.id)?.(reply.data.result)
  })
  worker.on('exit', () => {
    stopped = true
    models.close()
    for (const finish of pending.values()) finish(unavailable)
  })

  return {
    resources,
    offerWorkspace(projectId: string, root: RootGrant) {
      const ticket = randomUUID()
      worker.postMessage({ workspaceOffer: { projectId, ticket, root } })
      return ticket
    },
    progress: models.subscribe.bind(models),
    async configure(command: ModelCommand) {
      const result = await models.request(command)
      if (result.kind === 'catalog' && command.type !== 'list' && command.type !== 'test')
        send(models.selection())
      return result
    },
    subscribe: events.subscribe.bind(events),
    request(command: ProtocolCommand) {
      if (stopped) return unavailable
      const id = randomUUID()
      return new Promise<Response>((resolve) => {
        // This deadline only covers a single IPC exchange, never the task lifetime.
        const timer = setTimeout(
          () =>
            finish({
              kind: 'error',
              code: 'TIMEOUT',
              message: '请求响应超时，请刷新查看任务状态。',
            }),
          10_000,
        )
        function finish(result: Response) {
          clearTimeout(timer)
          pending.delete(id)
          if (
            result.kind === 'workspace' &&
            command.type === 'workspace' &&
            command.change?.type === 'deleteChat'
          ) {
            models.forget(command.change.id)
          }
          resolve(result)
        }
        pending.set(id, finish)
        try {
          worker.postMessage({ id, command })
        } catch {
          finish(unavailable)
        }
      })
    },
    stop: () => {
      models.close()
      worker.kill()
    },
  }
}
