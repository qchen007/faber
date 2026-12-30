import { z } from 'zod'
import { run, task, workspace } from '@faber/runtime/domain'
import { runEvent, type Listener } from '../events'
import { revision } from '@faber/artifacts'
import type { SettingsCommand, SettingsResponse } from '../settings'
import type { ModelCommand, ModelResponse, ModelProgress } from '../models'
import { protocolCommand, type ProtocolCommand } from '../commands/protocol-command'

export const citationChannel = 'faber:verify-citation:v1'
export const citationRequest = z.strictObject({
  artifactId: z.uuid(),
  revisionId: z.uuid(),
  index: z.int().nonnegative(),
})
export const sourcesChannel = 'faber:select-sources:v1'
export const pickedSources = z.array(z.strictObject({ id: z.uuid(), name: z.string().max(512) })).max(8)
export const agentChannel = 'faber:agent:v1'
export const linkChannel = 'faber:open-link:v1'
export const externalLink = z
  .string()
  .max(2048)
  .regex(/^https?:\/\/[^\s\\]+$/i)
  .refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return !url.username && !url.password
  })
export const eventChannel = 'faber:events:v1'
export const requestEnvelope = z.strictObject({ id: z.uuid(), command: protocolCommand })
const suggestion = z.strictObject({ name: z.string(), description: z.string() })
export type Suggestion = z.infer<typeof suggestion>
export const entry = z.strictObject({ task, run, artifactId: z.uuid().optional() })
export type Entry = z.infer<typeof entry>

export const response = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('description'), commands: z.array(suggestion), persistent: z.boolean() }),
  z.strictObject({ kind: z.literal('workspace'), workspace }),
  z.strictObject({ kind: z.literal('matches'), sessionIds: z.array(z.uuid()) }),
  z.strictObject({ kind: z.literal('history'), entries: z.array(entry) }),
  z.strictObject({ kind: z.literal('entry'), entry }),
  z.strictObject({ kind: z.literal('revisions'), revisions: z.array(revision) }),
  z.strictObject({ kind: z.literal('events'), events: z.array(runEvent) }),
  z.strictObject({
    kind: z.literal('error'),
    code: z.enum(['NOT_FOUND', 'CONFLICT', 'UNAVAILABLE', 'TIMEOUT', 'INTERNAL']),
    message: z.string(),
  }),
])
export type Response = z.infer<typeof response>
export const responseEnvelope = z.strictObject({ id: z.uuid(), result: response })
export interface AgentBridge {
  verifyCitation?(params: z.infer<typeof citationRequest>): Promise<string>
  selectSources?(sessionId: string): Promise<z.infer<typeof pickedSources>>
  openLink?(url: string): Promise<void>
  models?(command: ModelCommand): Promise<ModelResponse>
  onProgress?(listener: (value: ModelProgress) => void): () => void
  settings?(command: SettingsCommand): Promise<SettingsResponse>
  request(command: ProtocolCommand): Promise<Response>
  subscribe?(listener: Listener): () => void
}
