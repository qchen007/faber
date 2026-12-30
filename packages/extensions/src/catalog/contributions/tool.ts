import type { z } from 'zod'

export interface Tool<Input, Output> {
  name: string
  input: z.ZodType<Input>
  output: z.ZodType<Output>
  execute(input: Input, signal: AbortSignal): Promise<Output>
}

export interface ToolDescriptor {
  name: string
  source: string
  version: string
  description: string
  parameters: Record<string, unknown>
  effect: 'read' | 'write' | 'check'
}

export function toolView(descriptors: readonly ToolDescriptor[]) {
  const pinned = new Map(descriptors.map(tool => [tool.name, structuredClone(tool)]))
  if (pinned.size !== descriptors.length) throw new Error('工具名称重复')
  return {
    definitions: () => [...pinned.values()].map(({ name, description, parameters }) =>
      ({ type: 'function' as const, function: { name, description, parameters: structuredClone(parameters) } })),
    resolve(name: string, enabled: readonly ToolDescriptor[]) {
      const value = pinned.get(name)
      const actual = enabled.find(tool => tool.name === name)
      if (value && actual && JSON.stringify(value) === JSON.stringify(actual)) return structuredClone(value)
    },
  }
}
