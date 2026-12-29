import { z } from 'zod'

export const inputText = z.string().trim().min(1).max(4000)

// Sessions group conversations. Retrying a task preserves its original input.
export const task = z.strictObject({
  taskId: z.uuid(),
  sessionId: z.uuid(),
  input: inputText,
  createdAt: z.int(),
})
export type Task = z.infer<typeof task>
