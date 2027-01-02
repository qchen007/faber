import { UserError, type WorkCommand, type BindDirectory } from '../domain'
import type { RunStore } from '../ports/run-store'
import type { HostResult } from './requests'

function available(store: RunStore) {
  if (!store.work) throw new UserError('项目目录不可用。')
  return store.work
}
export function workRequest(store: RunStore, cmd: WorkCommand | BindDirectory): HostResult {
  const work = available(store)
  const board = (id: string, bindingOnly = false): HostResult => ({
    kind: 'board',
    binding: work.binding(id),
    entries: bindingOnly ? [] : work.tasks(id).map((key) => store.latest(key)!),
  })
  switch (cmd.type) {
    case 'listTasks':
      return board(cmd.projectId, cmd.bindingOnly)
    case 'bindDirectory':
      return { kind: 'board', binding: work.bind(cmd.projectId, cmd.root), entries: [] }
    case 'unbindWorkspace': {
      const id = work.project(cmd.bindingId)
      work.unbind(cmd.bindingId, cmd.generation)
      return board(id)
    }
    case 'readStepResult':
      return { kind: 'stepResult', result: work.stepResult(cmd.runId, cmd.sequence) }
  }
}
