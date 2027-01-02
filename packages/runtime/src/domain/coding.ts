import { z } from 'zod'

const id = z.uuid()
const version = z.int().positive()
const path = z.string().min(1).max(512)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const repository = z.strictObject({
  projectId: id,
  bindingId: id,
  generation: version,
  name: path,
  branch: z.string().max(256),
  root: z.string().min(1),
  identity: hash,
})
export type Repository = z.infer<typeof repository>
export const workspaceRoot = z.strictObject({
  path: z.string().min(1),
  identity: hash,
  branch: repository.shape.branch,
  name: path,
})
export type WorkspaceRoot = z.infer<typeof workspaceRoot>
// Only the native folder picker can send this command to the worker.
export const bindDirectory = z.strictObject({ type: z.literal('bindDirectory'), projectId: id, root: workspaceRoot })
export type BindDirectory = z.infer<typeof bindDirectory>
export const codingOptions = z.strictObject({
  mode: z.literal('coding'),
  bindingId: id,
  generation: version,
  intent: z.enum(['auto', 'analyze', 'edit', 'review']),
  acceptance: z.string().trim().max(800),
  modelId: id,
})
export type CodingOptions = z.infer<typeof codingOptions>
export const codingSpec = codingOptions.extend({
  purpose: z.enum(['work', 'continue', 'apply', 'inspect', 'reverse']),
  fromRunId: id.optional(),
  changeId: id.nullable(),
  feedback: z.string().max(4000).optional(),
})
export type CodingSpec = z.infer<typeof codingSpec>
const expected = { requestId: id, taskId: id, fromRunId: id, changeId: id.nullable() }
export const workCommands = [
  z.strictObject({ type: z.literal('unbindWorkspace'), bindingId: id, generation: version }),
  z.strictObject({ type: z.literal('listTasks'), projectId: id, bindingOnly: z.literal(true).optional() }),
  z.strictObject({ type: z.literal('readTask'), taskId: id }),
  z.strictObject({ type: z.literal('readStepResult'), runId: id, sequence: version }),
  z.strictObject({ type: z.literal('readChange'), taskId: id, changeId: id }),
  z.strictObject({
    type: z.literal('reviewChange'),
    ...expected,
    changeId: id,
    reviewId: id.nullable(),
    decision: z.enum(['accepted', 'returned', 'discarded']),
  }),
  z.strictObject({
    type: z.literal('continueTask'),
    ...expected,
    feedback: z.string().trim().max(4000),
    modelId: id.optional(),
    single: z.literal(true).optional(),
  }),
  z.strictObject({ type: z.literal('applyChangeSet'), ...expected, changeId: id }),
  z.strictObject({ type: z.literal('inspectChange'), ...expected, changeId: id }),
  z.strictObject({ type: z.literal('reverseChange'), ...expected, changeId: id }),
] as const
export type WorkCommand = z.infer<(typeof workCommands)[number]>
export type WorkOperation = Extract<WorkCommand, { fromRunId: string }>
export const changeFile = z.strictObject({
  path,
  beforeIdentity: hash.nullable(),
  before: z.string().nullable(),
  after: z.string().nullable(),
  beforeHash: hash.nullable(),
  afterHash: hash.nullable(),
})
export type ChangeFile = z.infer<typeof changeFile>
export const changeSet = z.strictObject({
  changeId: id,
  parentId: id.nullable(),
  digest: hash,
  files: z.array(changeFile).min(1).max(24),
  reverse: z.boolean(),
})
export type ChangeSet = z.infer<typeof changeSet>
export const checkReport = z.strictObject({
  changeId: id.nullable(),
  digest: hash,
  command: z.string(),
  environment: z.string(),
  result: z.enum(['passed', 'failed', 'unavailable', 'timeout', 'empty', 'cancelled']),
  duration: z.int().nonnegative(),
  log: z.string().max(16384),
  exitCode: z.int().nullable(),
  tests: z.int().nonnegative(),
})
export type CheckReport = z.infer<typeof checkReport>
const source = z.strictObject({
  path,
  start: version,
  end: version,
  digest: hash,
  text: z.string().max(16384),
})
const comparison = z.strictObject({
  path,
  state: z.enum(['base', 'candidate', 'conflict', 'unavailable']),
  text: z.string().nullable(),
})
export type Comparison = z.infer<typeof comparison>
const lines = z.strictObject({ added: z.int().nonnegative(), removed: z.int().nonnegative() })
const match = z.strictObject({ path, line: version.optional() })
const lookup = z.strictObject({
  kind: z.enum(['list', 'search', 'diff']),
  target: z.string().max(96),
  count: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  more: z.boolean(),
  matches: z.array(match).max(3),
})
export const stepResult = z.discriminatedUnion('kind', [
  source.pick({ text: true, start: true }).extend({ kind: z.literal('read') }),
  lookup.pick({ count: true, offset: true, more: true }).extend({
    kind: z.literal('list'), paths: z.array(path).max(40),
  }),
])
export type StepResult = z.infer<typeof stepResult>
// Only bounded metadata is returned on event replay. Source, patch and log bodies stay in work_steps.
export const workActivity = z.discriminatedUnion('kind', [
  lookup,
  source.pick({ path: true, start: true, end: true }).extend({ kind: z.literal('read') }),
  checkReport.pick({ result: true, tests: true, duration: true, changeId: true }).extend({
    kind: z.literal('check'), path, index: z.int().nonnegative().optional(),
  }),
  z.strictObject({
    kind: z.literal('change'), changeId: id, reverse: z.boolean(),
    files: z.array(z.strictObject({ path, lines: lines.nullable() })).max(24),
  }),
  z.strictObject({ kind: z.literal('comparison'), files: z.array(comparison.omit({ text: true })).max(24) }),
])
export type WorkActivity = z.infer<typeof workActivity>
export const workStep = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('change'), change: changeSet, stats: z.array(lines.nullable()).max(24).optional() }),
  z.strictObject({ kind: z.literal('check'), check: checkReport, index: z.int().nonnegative().optional() }),
  z.strictObject({ kind: z.literal('source'), source }),
  z.strictObject({ kind: z.literal('comparison'), items: z.array(comparison) }),
  z.strictObject({
    kind: z.literal('checkpoint'),
    digest: hash,
    changeId: id.nullable(),
    turns: version,
    tools: z.int().nonnegative(),
    tokens: z.int().nonnegative(),
  }),
  lookup.extend({ matches: z.array(match).max(40) }),
])
export type WorkStep = z.infer<typeof workStep>

export function projectActivity(step: WorkStep): WorkActivity | undefined {
  switch (step.kind) {
    case 'checkpoint': return
    case 'source': {
      const { path, start, end } = step.source
      return { kind: 'read', path, start, end }
    }
    case 'check': {
      const { result, tests, duration, changeId, command } = step.check
      const path = command.replace(/^(QuickJS test |vitest run )/, '')
      return { kind: 'check', path, result, tests, duration, changeId, index: step.index }
    }
    case 'change': {
      const { changeId, reverse, files } = step.change
      return {
        kind: 'change', changeId, reverse,
        files: files.map(({ path }, i) => ({ path, lines: step.stats?.[i] ?? null })),
      }
    }
    case 'comparison':
      return { kind: 'comparison', files: step.items.map(({ path, state }) => ({ path, state })) }
    default: return { ...step, matches: step.matches.slice(0, 3) }
  }
}
export const decision = z.enum(['pending', 'accepted', 'returned', 'discarded'])
export const workDetail = z.strictObject({
  versions: z.array(
    z.strictObject({ changeId: id, paths: z.array(path), reverse: z.boolean(), digest: hash }),
  ),
  evidence: z.array(source),
  checks: z.array(checkReport),
  comparison: z.array(comparison),
  receipts: z.array(
    z.strictObject({ runId: id, index: z.int(), state: z.string(), callId: id, changeId: id }),
  ),
  decision,
  reviewId: id.nullable(),
  checkpoint: workStep.options[4].nullable(),
})
export type WorkDetail = z.infer<typeof workDetail>
export interface WorkStore {
  bind(projectId: string, root: WorkspaceRoot): Repository
  unbind(bindingId: string, generation: number): void
  binding(projectId: string): Repository | undefined
  root(options: Pick<CodingOptions, 'bindingId' | 'generation'>): WorkspaceRoot
  project(bindingId: string): string
  tasks(projectId: string): string[]
  runs(taskId: string): string[]
  detail(taskId: string): WorkDetail
  stepResult(runId: string, sequence: number): StepResult
  change(taskId: string, changeId: string): ChangeSet
  review(command: Extract<WorkCommand, { type: 'reviewChange' }>): void
  previous(command: WorkOperation): string | undefined
  active(): boolean
  budget(taskId: string): { tokens: number; turns: number; tools: number }
}
