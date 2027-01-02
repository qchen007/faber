import { z } from 'zod'
import { repository, stepResult, run, task, workspace } from '@faber/runtime/domain'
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
export const folderChannel = 'faber:select-folder:v1'
export const openProjectChannel = 'faber:open-project:v1'
export const panelChannel = 'faber:local-panel:v1'
const panelTarget = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('project'),
    projectId: z.uuid(),
    bindingId: z.uuid(),
    generation: z.int().positive(),
  }),
  z.strictObject({ kind: z.literal('local'), id: z.uuid() }),
])
const relativePath = z.string().max(512)
export const panelRequest = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('pick') }),
  z.strictObject({ type: z.literal('list'), target: panelTarget, path: relativePath }),
  z.strictObject({ type: z.literal('read'), target: panelTarget, path: relativePath.min(1) }),
  z.strictObject({ type: z.literal('terminal'), target: panelTarget }),
])
export const openProjectReply = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('opened') }),
  z.strictObject({ kind: z.literal('error'), message: z.string() }),
])
export type OpenProjectReply = z.infer<typeof openProjectReply>
export const panelResponse = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('local'), id: z.uuid(), name: z.string() }),
  z.strictObject({
    kind: z.literal('folder'),
    items: z.array(z.strictObject({ path: relativePath, directory: z.boolean() })).max(5000),
  }),
  z.strictObject({ kind: z.literal('text'), content: z.string().max(524288) }),
  z.strictObject({
    kind: z.literal('image'),
    content: z
      .string()
      .max(12 * 1024 * 1024)
      .regex(/^data:image\/(png|jpeg|gif|webp);base64,/),
  }),
  z.strictObject({ kind: z.literal('error'), message: z.string() }),
  z.strictObject({ kind: z.literal('cancelled') }),
  z.strictObject({ kind: z.literal('opened') }),
])
export type PanelRequest = z.infer<typeof panelRequest>
export type PanelTarget = z.infer<typeof panelTarget>
export type PanelResponse = z.infer<typeof panelResponse>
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
  z.strictObject({ kind: z.literal('description'), commands: z.array(suggestion) }),
  z.strictObject({ kind: z.literal('board'), binding: repository.optional(), entries: z.array(entry) }),
  z.strictObject({ kind: z.literal('stepResult'), result: stepResult }),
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
  panel?(request: PanelRequest): Promise<PanelResponse>
  pickWorkspace?(projectId: string): Promise<Response | null>
  openWorkspace?(projectId: string): Promise<OpenProjectReply>
  verifyCitation?(params: z.infer<typeof citationRequest>): Promise<string>
  selectSources?(sessionId: string): Promise<z.infer<typeof pickedSources>>
  openLink?(url: string): Promise<void>
  models?(command: ModelCommand): Promise<ModelResponse>
  onProgress?(listener: (value: ModelProgress) => void): () => void
  settings?(command: SettingsCommand): Promise<SettingsResponse>
  request(command: ProtocolCommand): Promise<Response>
  subscribe?(listener: Listener): () => void
}
