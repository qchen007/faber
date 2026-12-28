import { transition } from '@faber/domain'
import type { RunStore } from '../../ports/run-store'

export function markInterrupted(store: RunStore) {
  for (const { run } of store.unfinished()) {
    store.update(transition(run, 'interrupted', '上次运行中断，请核对后再决定是否重试。'))
  }
}
