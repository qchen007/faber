import { z } from 'zod'

export const pluginManifest = z.strictObject({
  name: z.string().trim().min(1).max(64),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  permissions: z.array(z.string()),
  commands: z.array(z.string()).refine(items => new Set(items).size === items.length),
  handlers: z.record(z.string(), z.string()).optional(),
  skills: z.array(z.string()).optional(),
})
