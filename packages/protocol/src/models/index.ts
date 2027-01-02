import { z } from 'zod'
import {
  connectionFields, modelCatalog, modelDefinition, modelRef, modelRoute, inputText, maxHistoryTurns, maxPromptBytes,
} from '@faber/runtime/domain'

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
  type ProviderId,
} from '@faber/runtime/domain'

export const modelsChannel = 'faber:models:v1'
export const progressChannel = 'faber:progress:v1'
export const modelProgress = z.strictObject({
  runId: z.uuid(), text: z.string().max(1_000_000), paused: z.boolean().optional(),
})
export type ModelProgress = z.infer<typeof modelProgress>
const saved = { id: z.uuid(), revision: z.int().positive() }
const write = {
  connection: connectionFields,
  revision: z.int().nonnegative(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[!-~]+$/)
    .nullable()
    .optional(),
  sessionOnly: z.boolean().optional(),
}
export const modelCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('list') }),
  z.strictObject({ type: z.literal('saveConnection'), ...write }),
  z.strictObject({ type: z.literal('test'), ...write }),
  z.strictObject({ type: z.literal('deleteConnection'), ...saved }),
  z.strictObject({ type: z.literal('discover'), ...saved }),
  z.strictObject({ type: z.literal('saveModel'), ...saved, model: modelDefinition }),
  z.strictObject({ type: z.literal('deleteModel'), ...saved, modelId: z.uuid() }),
  z.strictObject({ type: z.literal('setDefault'), modelId: z.uuid().nullable() }),
  z.strictObject({ type: z.literal('progress'), runId: z.uuid() }),
  z.strictObject({ type: z.literal('setGenerationPaused'), runId: z.uuid(), paused: z.boolean() }),
])
export type ModelCommand = z.infer<typeof modelCommand>
export const modelResponse = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('catalog'), catalog: modelCatalog, message: z.string().optional() }),
  z.strictObject({ kind: z.literal('progress'), value: modelProgress.nullable() }),
  z.strictObject({ kind: z.literal('error'), message: z.string() }),
])
export type ModelResponse = z.infer<typeof modelResponse>

const ordinary = inputText.refine(value => !value.startsWith('/'))
const historyTurn = z.strictObject({ user: ordinary, assistant: z.string().min(1).max(maxPromptBytes) })
export const inferenceRequest = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('generate'), runId: z.uuid(), model: modelRef, sessionId: z.uuid(),
    input: ordinary, history: z.array(historyTurn).max(maxHistoryTurns), estimatedTokens: z.int().positive().optional(),
  }).refine(({ input, history }) => {
    const encoder = new TextEncoder()
    let size = encoder.encode(input).byteLength
    for (const { user, assistant } of history) {
      size += encoder.encode(user).byteLength + encoder.encode(assistant).byteLength
      if (size > maxPromptBytes) return false
    }
    return true
  }),
  z.strictObject({ kind: z.literal('abort'), runId: z.uuid() }),
])
export type InferenceRequest = z.infer<typeof inferenceRequest>
export const inferenceReply = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('selection'), defaultId: z.uuid().nullable(), routes: z.array(modelRoute).max(200_000) }),
  z.strictObject({ kind: z.literal('delta'), runId: z.uuid(), chunk: z.string().max(1_000_000) }),
  z.strictObject({ kind: z.literal('end'), runId: z.uuid(), error: z.string().max(500).optional() }),
])
export type InferenceReply = z.infer<typeof inferenceReply>
