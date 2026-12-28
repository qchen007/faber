export interface MemoryProvider {
  recall(query: string): Promise<string[]>
  write(content: string): Promise<void>
}
