import { z } from 'zod'
import { connectionFields, modelCatalog, modelDefinition, modelRef, inputText } from '@faber/runtime/domain'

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
export const modelProgress = z.strictObject({ runId: z.uuid(), text: z.string().max(1_000_000) })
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
  z.strictObject({ type: z.literal('revoke'), ...saved }),
  z.strictObject({ type: z.literal('discover'), ...saved }),
  z.strictObject({ type: z.literal('saveModel'), ...saved, model: modelDefinition }),
  z.strictObject({ type: z.literal('deleteModel'), ...saved, modelId: z.uuid() }),
  z.strictObject({ type: z.literal('setDefault'), modelId: z.uuid().nullable() }),
  z.strictObject({ type: z.literal('progress'), runId: z.uuid() }),
])
export type ModelCommand = z.infer<typeof modelCommand>
export const modelResponse = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('catalog'), catalog: modelCatalog, message: z.string().optional() }),
  z.strictObject({ kind: z.literal('progress'), value: modelProgress.nullable() }),
  z.strictObject({ kind: z.literal('error'), message: z.string() }),
])
export type ModelResponse = z.infer<typeof modelResponse>

export const inferenceRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('generate'), runId: z.uuid(), model: modelRef, input: inputText }),
  z.strictObject({ kind: z.literal('abort'), runId: z.uuid() }),
])
export type InferenceRequest = z.infer<typeof inferenceRequest>
export const inferenceReply = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('selection'), model: modelRef.optional() }),
  z.strictObject({ kind: z.literal('delta'), runId: z.uuid(), chunk: z.string().max(1_000_000) }),
  z.strictObject({ kind: z.literal('end'), runId: z.uuid(), error: z.string().max(500).optional() }),
])
export type InferenceReply = z.infer<typeof inferenceReply>
