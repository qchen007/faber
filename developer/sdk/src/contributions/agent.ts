export interface AgentDefinition {
  name: string
  model: string | null
  skills: string[]
  tools: string[]
}
