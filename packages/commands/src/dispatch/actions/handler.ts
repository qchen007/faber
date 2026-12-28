import type { Action } from '../../spec/action'

export type HandlerAction = Action & { type: 'handler' }
