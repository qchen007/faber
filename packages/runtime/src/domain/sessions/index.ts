import { z } from 'zod'
import { agentOptions, permission } from '../runs/agent-run'
import { inputText } from '../tasks/task'

const name = z.string().trim().min(1).max(100)
const projectId = z.uuid().nullable()
export const project = z.strictObject({ id: z.uuid(), name, pinned: z.boolean().default(false) })
export const chatPreferences = z.strictObject({
  model: z.union([z.enum(['default', 'local']), z.uuid()]),
  contextEnabled: z.boolean(),
  permission: permission.optional(),
})
export type ChatPreferences = z.infer<typeof chatPreferences>
export const defaultChatPreferences: ChatPreferences = { model: 'default', contextEnabled: true }
const preferences = {
  initialProjectId: z.uuid().optional(),
  initialPreferences: chatPreferences.optional(),
  single: z.literal(true).optional(),
}
export const startOptions = agentOptions.partial().extend(preferences)
export function defaultPermission(projectId?: string | null) {
  return projectId ? ('project' as const) : ('read' as const)
}
export type StartOptions = z.infer<typeof startOptions>
export const chat = z.strictObject({
  id: z.uuid(),
  title: name,
  projectId,
  pinned: z.boolean(),
  archived: z.boolean(),
  updatedAt: z.int(),
  activity: z.enum(['running', 'approval', 'paused']).optional(),
  preferences: chatPreferences.optional(),
  contextStartTaskId: z.uuid().optional(),
  contextStartRunId: z.uuid().optional(),
})
export const schedule = z.strictObject({
  id: z.uuid(),
  name,
  projectId,
  command: inputText.regex(/^\//),
  frequency: z.enum(['daily', 'weekdays', 'weekly']),
  weekday: z.int().min(0).max(6),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  enabled: z.boolean(),
})
export const draftSummary = z.strictObject({
  artifactId: z.uuid(),
  sessionId: z.uuid(),
  kind: z.enum(['skill', 'plugin', 'document']),
  input: z.string(),
  version: z.int().positive(),
  createdAt: z.int(),
})
export const workspace = z.strictObject({
  projects: z.array(project),
  chats: z.array(chat),
  schedules: z.array(schedule),
  drafts: z.array(draftSummary),
})
export const workspaceChange = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('saveProject'), project }),
  z.strictObject({ type: z.literal('removeProject'), id: z.uuid() }),
  z.strictObject({ type: z.literal('archiveProject'), id: z.uuid(), archived: z.boolean() }),
  z.strictObject({ type: z.literal('createChat'), id: z.uuid(), projectId: z.uuid() }),
  z.strictObject({ type: z.literal('configureChat'), id: z.uuid(), preferences: chatPreferences }),
  z.strictObject({ type: z.literal('resetContext'), id: z.uuid() }),
  z.strictObject({
    type: z.literal('updateChat'),
    id: z.uuid(),
    title: name.optional(),
    projectId: projectId.optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('deleteChat'), id: z.uuid() }),
  z.strictObject({ type: z.literal('saveSchedule'), schedule }),
  z.strictObject({ type: z.literal('removeSchedule'), id: z.uuid() }),
])

export type Project = z.infer<typeof project>
export type Chat = z.infer<typeof chat>
export type Schedule = z.infer<typeof schedule>
export type DraftSummary = z.infer<typeof draftSummary>
export type Workspace = z.infer<typeof workspace>
export type WorkspaceChange = z.infer<typeof workspaceChange>
