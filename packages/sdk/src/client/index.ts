import type { AgentBridge, ProtocolCommand, Response, WorkspaceChange } from '@faber/protocol'

export class RequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

export function createClient(bridge: AgentBridge) {
  async function request<K extends Response['kind']>(command: ProtocolCommand, kind: K) {
    const response = await bridge.request(command)
    if (response.kind === 'error') throw new RequestError(response.code, response.message)
    if (response.kind !== kind) throw new RequestError('PROTOCOL', '响应类型不匹配')
    return response as Extract<Response, { kind: K }>
  }

  return {
    subscribe: bridge.subscribe?.bind(bridge),
    describe: () => request({ type: 'describe' }, 'description'),
    workspace: async (change?: WorkspaceChange) => (await request({ type: 'workspace', change }, 'workspace')).workspace,
    search: async (query: string) => (await request({ type: 'search', query }, 'matches')).sessionIds,
    conversation: async (sessionId: string) => (await request({ type: 'conversation', sessionId }, 'history')).entries,
    history: async () => (await request({ type: 'history' }, 'history')).entries,
    start: async (input: string, sessionId: string = crypto.randomUUID(), requestId: string = crypto.randomUUID()) =>
      (await request({ type: 'start', input, sessionId, requestId }, 'entry')).entry,
    retry: async (taskId: string, requestId: string = crypto.randomUUID()) =>
      (await request({ type: 'retry', taskId, requestId }, 'entry')).entry,
    read: async (runId: string) => (await request({ type: 'read', runId }, 'entry')).entry,
    cancel: async (runId: string) => (await request({ type: 'cancel', runId }, 'entry')).entry,
    revisions: async (artifactId: string) =>
      (await request({ type: 'revisions', artifactId }, 'revisions')).revisions,
    revise: async (artifactId: string, baseRevisionId: string, content: string) =>
      (await request({ type: 'revise', artifactId, baseRevisionId, content }, 'revisions')).revisions,
    events: async (runId: string, after = 0) =>
      (await request({ type: 'events', runId, after }, 'events')).events,
  }
}
