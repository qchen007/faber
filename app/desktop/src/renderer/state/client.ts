import { createClient, RequestError } from '@faber/sdk'

export const client = createClient(window.agent)

export function explain(cause: unknown) {
  return cause instanceof RequestError ? cause.message : '请求失败，请检查本地运行进程。'
}
