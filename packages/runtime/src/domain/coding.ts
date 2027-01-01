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
  root: z.string().optional(),
  authorized: z.boolean(),
})
export type Repository = z.infer<typeof repository>
export interface RootGrant {
  path: string
  identity: string
  branch: string
  name: string
}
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
  z.strictObject({ type: z.literal('bindWorkspace'), projectId: id, ticket: id }),
  z.strictObject({ type: z.literal('unbindWorkspace'), bindingId: id, generation: version }),
  z.strictObject({ type: z.literal('listTasks'), projectId: id, bindingOnly: z.literal(true).optional() }),
  z.strictObject({ type: z.literal('readTask'), taskId: id }),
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
export const workStep = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('change'), change: changeSet }),
  z.strictObject({ kind: z.literal('check'), check: checkReport }),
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
])
export type WorkStep = z.infer<typeof workStep>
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
  offer(projectId: string, ticket: string, root: RootGrant): void
  bind(projectId: string, ticket: string): Repository
  unbind(bindingId: string, generation: number): void
  binding(projectId: string): Repository | undefined
  root(options: Pick<CodingOptions, 'bindingId' | 'generation'>): RootGrant
  project(bindingId: string): string
  tasks(projectId: string): string[]
  runs(taskId: string): string[]
  detail(taskId: string): WorkDetail
  change(taskId: string, changeId: string): ChangeSet
  review(command: Extract<WorkCommand, { type: 'reviewChange' }>): void
  previous(command: WorkOperation): string | undefined
  active(): boolean
  budget(taskId: string): { tokens: number; turns: number; tools: number }
}
