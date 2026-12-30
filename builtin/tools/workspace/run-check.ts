import { ActionError, type ActionGate } from '@faber/actions'
import { snapshot, type SelectedSource } from './read-text'
import { checkSyntax } from '../../../packages/adapters/sandbox/runners/check'
import { z } from 'zod'
export const checkInput = z.strictObject({
  source: z.string().regex(/^[A-H]$/),
  check: z.literal('javascript-syntax'),
})

export async function runCheck(
  gate: ActionGate,
  runId: string,
  key: string,
  file: SelectedSource,
  version: string,
  signal: AbortSignal,
  enabled: () => boolean,
  parser: typeof checkSyntax | undefined = checkSyntax,
) {
  const scope = {
    subject: runId,
    capability: 'checks_run',
    version: '1',
    effect: 'check' as const,
    purpose: 'javascript-syntax',
    material: version,
    target: file.selectionId,
  }
  return gate.invoke({
    key,
    scope,
    payload: JSON.stringify([file.identity, version, 'javascript-syntax']),
    title: '运行 JavaScript 语法检查？',
    detail:
      file.path + ' · ' + version.slice(0, 12) + '\n仅解析传统脚本语法，限时 5 秒。不运行文件，不加载依赖。',
    authority: () => ({
      enabled: enabled(),
      version: '1',
      isolated: typeof parser === 'function',
      ceiling: ['check'],
      resources: [scope.target],
    }),
    perform: async () => {
      const current = await snapshot(file)
      if (current.version !== version) throw new ActionError('BASE_CHANGED')
      const ok = await parser(current.text, AbortSignal.any([signal, AbortSignal.timeout(5000)])).catch(
        () => {
          throw new ActionError('语法检查失败或超时。')
        },
      )
      if ((await snapshot(file)).version !== version) throw new ActionError('BASE_CHANGED')
      return { source: file.alias, version, ok }
    },
    evidence: (r) => JSON.stringify(r),
  })
}
