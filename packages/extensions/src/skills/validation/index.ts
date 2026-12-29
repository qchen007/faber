import { z } from 'zod'

export const skillMetadata = z.strictObject({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1),
})
