export const clickLimit = 5
export type ButtonTarget = {
  id: number
  label: string
  // Fractions of the captured window, not coordinates for input injection.
  x: number
  y: number
  width: number
  height: number
}
export type Observation = {
  title: string
  image: string | null
  buttons: ButtonTarget[]
  history: string[]
}
export type Decision =
  | { action: 'done' | 'stop'; reason: string }
  | { action: 'click'; id: number; reason: string }
export type Plan = { decision: Decision; ticket: string }
export type AgentError = { error: string; ended?: boolean }
