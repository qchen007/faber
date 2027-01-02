import type {
  AgentBridge,
  ModelCommand,
  ProtocolCommand,
  Response,
  SettingsCommand,
  StartOptions,
  WorkspaceChange,
  WorkOperation,
} from '@faber/protocol'

export class RequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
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
    panel: bridge.panel?.bind(bridge),
    async pickWorkspace(projectId: string) {
      const result = await bridge.pickWorkspace?.(projectId)
      if (!result) return
      if (result.kind === 'error') throw new RequestError(result.code, result.message)
      if (result.kind !== 'board' || result.binding?.projectId !== projectId)
        throw new RequestError('PROTOCOL', '项目目录绑定失败。')
      return result
    },
    unbindWorkspace: (bindingId: string, generation: number) =>
      request({ type: 'unbindWorkspace', bindingId, generation }, 'board'),
    listTasks: (projectId: string) => request({ type: 'listTasks', projectId }, 'board'),
    binding: async (projectId: string) => (await request({ type: 'listTasks', projectId, bindingOnly: true }, 'board')).binding,
    readTask: (taskId: string) => request({ type: 'readTask', taskId }, 'work'),
    readStepResult: async (runId: string, sequence: number) =>
      (await request({ type: 'readStepResult', runId, sequence }, 'stepResult')).result,
    readChange: async (taskId: string, changeId: string) =>
      (await request({ type: 'readChange', taskId, changeId }, 'change')).change,
    reviewChange: (command: Extract<WorkOperation, { type: 'reviewChange' }>) => request(command, 'work'),
    runWork: async (command: Exclude<WorkOperation, { type: 'reviewChange' }>) =>
      (await request(command, 'entry')).entry,
    verifyCitation: bridge.verifyCitation?.bind(bridge),
    selectSources: bridge.selectSources?.bind(bridge),
    openLink: bridge.openLink?.bind(bridge),
    onProgress: bridge.onProgress?.bind(bridge),
    async models(command: ModelCommand) {
      if (!bridge.models) throw new RequestError('UNAVAILABLE', '此窗口无法访问模型设置。')
      const result = await bridge.models(command)
      if (result.kind === 'error') throw new RequestError('MODELS', result.message)
      return result
    },
    async settings(command: SettingsCommand) {
      if (!bridge.settings) throw new RequestError('UNAVAILABLE', '当前窗口无法访问本机设置。')
      const result = await bridge.settings(command)
      if (result.kind === 'error') throw new RequestError('SETTINGS', result.message)
      return result
    },
    subscribe: bridge.subscribe?.bind(bridge),
    describe: () => request({ type: 'describe' }, 'description'),
    workspace: async (change?: WorkspaceChange) =>
      (await request({ type: 'workspace', change }, 'workspace')).workspace,
    search: async (query: string) => (await request({ type: 'search', query }, 'matches')).sessionIds,
    conversation: async (sessionId: string) =>
      (await request({ type: 'conversation', sessionId }, 'history')).entries,
    history: async () => (await request({ type: 'history' }, 'history')).entries,
    start: async (
      input: string,
      sessionId: string = crypto.randomUUID(),
      requestId: string = crypto.randomUUID(),
      options?: StartOptions,
    ) =>
      (await request({ type: 'start', input, sessionId, requestId, ...(options && { options }) }, 'entry'))
        .entry,
    retry: async (taskId: string, requestId: string = crypto.randomUUID(), selectionIds?: string[]) =>
      (await request({ type: 'retry', taskId, requestId, ...(selectionIds && { selectionIds }) }, 'entry'))
        .entry,
    read: async (runId: string) => (await request({ type: 'read', runId }, 'entry')).entry,
    cancel: async (runId: string) => (await request({ type: 'cancel', runId }, 'entry')).entry,
    reconcileCall: async (runId: string, callId: string) =>
      (await request({ type: 'reconcileCall', runId, callId, requestId: crypto.randomUUID() }, 'entry'))
        .entry,
    exportRevision: async (artifactId: string, revisionId: string, requestId: string = crypto.randomUUID()) =>
      (await request({ type: 'exportRevision', artifactId, revisionId, requestId }, 'entry')).entry,
    control: async (type: 'pause' | 'resume', runId: string, expectedControlVersion: number) =>
      (await request({ type, runId, expectedControlVersion, requestId: crypto.randomUUID() }, 'entry')).entry,
    revisions: async (artifactId: string) =>
      (await request({ type: 'revisions', artifactId }, 'revisions')).revisions,
    revise: async (artifactId: string, baseRevisionId: string, content: string) =>
      (await request({ type: 'revise', artifactId, baseRevisionId, content }, 'revisions')).revisions,
    events: async (runId: string, after = 0) =>
      (await request({ type: 'events', runId, after }, 'events')).events,
  }
}
