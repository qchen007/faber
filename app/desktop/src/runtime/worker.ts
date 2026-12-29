import { dueSlot } from '@faber/automation'
import { createDesktopHost } from './bootstrap/execution'
import { openStore } from './bootstrap/storage'
import { handleRequest } from './gateway'

const host = createDesktopHost(openStore(process.argv[2]))
host.subscribe(event => process.parentPort.postMessage({ event }))

process.parentPort.on('message', ({ data }) => {
  const reply = handleRequest(host, data)
  if (reply) process.parentPort.postMessage(reply)
})

function tick() {
  const now = new Date()
  try {
    host.tick(item => dueSlot(item, now))
  } catch (error) {
    console.error('定时任务检查失败', error)
  }
}
tick()
setInterval(tick, 15_000).unref()
