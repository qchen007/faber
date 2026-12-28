import type { z } from 'zod'

export interface Tool<Input, Output> {
  name: string
  input: z.ZodType<Input>
  output: z.ZodType<Output>
  execute(input: Input, signal: AbortSignal): Promise<Output>
}
