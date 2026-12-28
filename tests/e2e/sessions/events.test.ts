import { expect, test } from 'vitest'
import { withDesktop } from '../desktop'

test('桌面桥接只通知已提交的状态事件，按游标可以补读', async () => {
  await withDesktop(async page => {
    const events = await page.evaluate(async () => {
      const bridge = window.agent
      if (!bridge.subscribe) throw new Error('缺少事件订阅')
      const received: number[] = []
      let unsubscribe: () => void
      const done = new Promise<string>(resolve => {
        unsubscribe = bridge.subscribe!(event => {
          received.push(event.sequence)
          if (event.status === 'completed') resolve(event.runId)
        })
      })
      await bridge.request({
        type: 'start', input: '/help', sessionId: crypto.randomUUID(), requestId: crypto.randomUUID(),
      })
      const runId = await done
      unsubscribe!()
      const result = await bridge.request({ type: 'events', runId, after: 1 })
      if (result.kind !== 'events') throw new Error('无法补读运行事件')
      return { received, replayed: result.events.map(event => event.sequence) }
    })
    expect(events).toEqual({ received: [1, 2, 3], replayed: [2, 3] })
  })
})
