import { createDesktopHost } from './bootstrap/execution'
import { openStore } from './bootstrap/storage'
import { handleRequest } from './gateway'

const host = createDesktopHost(openStore(process.argv[2]))
host.subscribe(event => process.parentPort.postMessage({ event }))

process.parentPort.on('message', ({ data }) => {
  const reply = handleRequest(host, data)
  if (reply) process.parentPort.postMessage(reply)
})
