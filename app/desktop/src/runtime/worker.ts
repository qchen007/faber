import { agentExecutor } from './bootstrap/agent'
import { PrivateClient } from './gateway/private'
import { dueSlot } from '@faber/automation'
import { createDesktopHost } from './bootstrap/execution'
import { openStore } from './bootstrap/storage'
import { handleRequest } from './gateway'
import { WorkerModels } from './gateway/models'

const privateClient = new PrivateClient((privateRequest) =>
  process.parentPort.postMessage({ privateRequest }),
)
const models = new WorkerModels((request) => process.parentPort.postMessage({ inference: request }))
const store = openStore(process.argv[2])
const host = createDesktopHost(
  store,
  models.forRun.bind(models),
  models.resolve.bind(models),
  agentExecutor(privateClient, store.work),
)
host.subscribe((event) => process.parentPort.postMessage({ event }))

process.parentPort.on('message', ({ data }) => {
  if (data?.workspaceOffer) {
    const { projectId, ticket, root } = data.workspaceOffer
    store.work.offer(projectId, ticket, root)
    return
  }
  if (data?.workKey) {
    store.work.unlock(data.workKey)
    return
  }
  if (data?.privateReply) return privateClient.receive(data.privateReply)
  if (data?.inference) return models.receive(data.inference)
  const reply = handleRequest(host, data)
  if (reply) process.parentPort.postMessage(reply)
})

function tick() {
  const now = new Date()
  try {
    host.tick((item) => dueSlot(item, now))
  } catch (error) {
    console.error('定时任务检查失败', error)
  }
}
tick()
setInterval(tick, 15_000).unref()
