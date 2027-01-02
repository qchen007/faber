export * from './client'
export { externalLink, type PanelTarget, type PanelRequest, type PanelResponse } from '@faber/protocol'
export {
  providers,
  protocols,
  capabilityNames,
  selectedModel,
  usable,
  createModel,
  parameterRules,
  parameterError,
  normalizeEndpoint,
  type ConnectionFields,
  type ModelCatalog,
  type ModelConnection,
  type ModelDefinition,
  type ModelParameters,
  type ModelProtocol,
  type ModelCommand,
  type ModelProgress,
  type ProviderId,
} from '@faber/protocol'
export { defaultPreferences, type Appearance, type Preferences, type SettingsCommand } from '@faber/protocol'
export type { AgentBridge, Entry, Suggestion } from '@faber/protocol'
export { isActive, type RunEvent } from '@faber/protocol'
export type { Revision } from '@faber/artifacts'
export * from './stream'
export type { Repository, ChangeSet, CheckReport, WorkCommand } from '@faber/protocol'
export type { Project, Chat, Schedule, DraftSummary, Workspace, WorkspaceChange } from '@faber/protocol'
export {
  defaultPermission,
  defaultChatPreferences,
  type ChatPreferences,
  type StartOptions,
  type RunContext,
} from '@faber/protocol'
