export interface ToolIntent {
  id: string
  name: string
  arguments: string
}
export interface ModelResponse {
  text: string
  calls: ToolIntent[]
  usage?: number
  reasoned?: boolean
  reasoning?: string
}
export interface LoopFrame {
  turns: number
  tools: number
  deadlineAt: number
  tokensLeft: number
  cancelled: boolean
}
export type NextStep =
  | { kind: 'requestModel'; finalOnly: boolean }
  | { kind: 'requestTools'; calls: ToolIntent[] }
  | { kind: 'proposeDelivery'; text: string }
  | { kind: 'stop'; reason: string }
