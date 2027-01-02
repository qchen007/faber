import { type createClient, RequestError, type StartOptions } from '@faber/sdk'

export type Command = {
  agent?: Pick<StartOptions, 'selectionIds' | 'deliverable' | 'allowPartial'>
  input: string
  source: 'editor' | 'completion' | 'shortcut'
}

export type Submission = { sessionId: string; options?: StartOptions } & (
  | { source: 'editor' | 'completion'; input: string; editVersion: number }
  | { source: 'shortcut' | 'schedule'; input: string }
  | { source: 'retry'; taskId: string }
)

export type Request = Submission & { requestId: string }

type Client = Pick<ReturnType<typeof createClient>, 'start' | 'retry'>

export async function dispatch(client: Client, request: Request) {
  try {
    if (request.source === 'retry') await client.retry(request.taskId, request.requestId)
    else await client.start(request.input, request.sessionId, request.requestId, request.options)
    return { status: 'accepted' } as const
  } catch (cause) {
    if (cause instanceof RequestError && cause.code === 'TIMEOUT')
      return { status: 'uncertain', request } as const
    return { status: 'failed', cause } as const
  }
}
