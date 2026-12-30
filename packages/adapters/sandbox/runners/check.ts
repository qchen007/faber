import { Worker } from 'node:worker_threads'

// A fixed syntax parser, not a general command runner. The user's text is only
// parsed by V8 and never evaluated or interpolated into the worker program.
const parser = `
  const { parentPort, workerData } = require('node:worker_threads')
  const { Script } = require('node:vm')
  try {
    new Script(workerData, { filename: 'selected.js' })
    parentPort.postMessage(true)
  } catch {
    parentPort.postMessage(false)
  }
`

export async function checkSyntax(text: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const worker = new Worker(parser, {
    eval: true,
    workerData: text,
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 32, stackSizeMb: 2 },
  })
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const stop = () => reject(new Error('检查被中止。'))
      signal.addEventListener('abort', stop, { once: true })
      worker.once('message', (result) => resolve(result === true))
      worker.once('error', reject)
      worker.once('exit', () => {
        signal.removeEventListener('abort', stop)
        stop()
      })
    })
  } finally {
    await worker.terminate()
  }
}
