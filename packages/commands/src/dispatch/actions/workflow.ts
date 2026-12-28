import type { Action } from '../../spec/action'

export type WorkflowAction = Action & { type: 'workflow' }
