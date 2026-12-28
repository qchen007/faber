import { requestEnvelope, type Response } from '@faber/protocol'
import { RuntimeHost } from '@faber/runtime'
import { SqliteRunStore } from '@faber/storage'
import { desktopCommands } from './bootstrap/commands'

const store = new SqliteRunStore(process.argv[2])
const host = new RuntimeHost(store, { commands: desktopCommands() })
host.subscribe(event => process.parentPort.postMessage({ event }))

process.parentPort.on('message', ({ data }) => {
  const request = requestEnvelope.safeParse(data)
  if (!request.success) return
  const { id, command } = request.data
  let result: Response
  try {
    result = host.request(command)
  } catch (error) {
    console.error('运行时请求失败', error)
    result = { kind: 'error', code: 'INTERNAL', message: '运行时处理请求失败。' }
  }
  process.parentPort.postMessage({ id, result })
})
