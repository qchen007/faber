import { type createClient, RequestError, type StartOptions, type WorkOperation } from '@faber/sdk'

export type Command = {
  agent?: Extract<StartOptions, { mode: 'agent' }>
  input: string
  source: 'editor' | 'completion' | 'shortcut'
}

export type FollowUp = Pick<
  Extract<WorkOperation, { type: 'continueTask' }>,
  'taskId' | 'fromRunId' | 'changeId' | 'modelId'
>
export type Submission = { sessionId: string; options?: StartOptions; followUp?: FollowUp } & (
  | { source: 'editor' | 'completion'; input: string; editVersion: number }
  | { source: 'shortcut' | 'schedule'; input: string }
  | { source: 'retry'; taskId: string }
)

export type Request = Submission & { requestId: string }

type Client = Pick<ReturnType<typeof createClient>, 'start' | 'retry' | 'runWork'>

export async function dispatch(client: Client, request: Request) {
  try {
    if (request.source === 'retry') await client.retry(request.taskId, request.requestId)
    else if (request.followUp)
      await client.runWork({
        ...request.followUp,
        type: 'continueTask',
        requestId: request.requestId,
        feedback: request.input,
        ...(request.options?.single && { single: true }),
      })
    else await client.start(request.input, request.sessionId, request.requestId, request.options)
    return { status: 'accepted' } as const
  } catch (cause) {
    if (cause instanceof RequestError && cause.code === 'TIMEOUT')
      return { status: 'uncertain', request } as const
    return { status: 'failed', cause } as const
  }
}
