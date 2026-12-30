import type { ResourcePicker } from './resource-picker'
import type { AgentRequests } from '../models/agent-request'
import { dialog } from 'electron'
import { decideOperation } from './decision-dialog'
import type { PrivateRequest } from '../../runtime/gateway/private'

export async function handlePrivate(
  request: PrivateRequest,
  models: AgentRequests,
  resources: ResourcePicker,
) {
  switch (request.method) {
    case 'resolveSources':
      return resources.resolve(request.runId, request.input.sessionId, request.input.ids)
    case 'prepare':
      return models.prepare(request.runId, request.input.ref, request.input.input)
    case 'generate':
      return models.send(request.runId, request.input.handle, request.input.digest, request.input.permit)
    case 'saveTarget': {
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: '另存为新文件',
        defaultPath: request.input,
      })
      return canceled ? '' : (filePath ?? '')
    }
    case 'approve':
      return decideOperation(request.input)
  }
}
