import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { app, utilityProcess } from 'electron'
import { RunEvents } from '@faber/runtime/events'
import { runEvent, responseEnvelope, type ProtocolCommand, type Response } from '@faber/protocol'

const unavailable = { kind: 'error', code: 'UNAVAILABLE', message: '运行进程不可用，请重新启动 Faber。' } as const

export function launchRuntime() {
  const database = process.env.FABER_PERSIST_HISTORY === '1'
    ? join(app.getPath('userData'), 'history.sqlite')
    : ':memory:'
  const worker = utilityProcess.fork(join(import.meta.dirname, 'worker.js'), [database])
  const pending = new Map<string, (result: Response) => void>()
  const events = new RunEvents()
  let stopped = false

  worker.on('message', (data) => {
    if (data?.event) {
      const event = runEvent.safeParse(data.event)
      if (event.success) events.publish(event.data)
      return
    }
    const reply = responseEnvelope.safeParse(data)
    if (reply.success) pending.get(reply.data.id)?.(reply.data.result)
  })
  worker.on('exit', () => {
    stopped = true
    for (const finish of pending.values()) finish(unavailable)
  })

  return {
    subscribe: events.subscribe.bind(events),
    request(command: ProtocolCommand) {
      if (stopped) return unavailable
      const id = randomUUID()
      return new Promise<Response>((resolve) => {
        // This deadline only covers a single IPC exchange, never the task lifetime.
        const timer = setTimeout(() => finish({
          kind: 'error', code: 'TIMEOUT', message: '请求响应超时，请刷新查看任务状态。',
        }), 10_000)
        function finish(result: Response) {
          clearTimeout(timer)
          pending.delete(id)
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
    stop: () => worker.kill(),
  }
}
