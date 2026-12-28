import type { CommandSpec } from '@faber/commands'

export const version = {
  name: '/version',
  description: '查看客户端版本',
  action: { type: 'handler', target: 'system.version' },
} satisfies CommandSpec
