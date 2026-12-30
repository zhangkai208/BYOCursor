import type { CommandResult } from './command'
import type { AgentError, Observation, Plan } from './agent'
import type { WireOptions } from './protocol'
export interface ModelProfile extends WireOptions {
  baseUrl: string
  model: string
  hasKey: boolean
}
export interface ProfileInput extends WireOptions {
  baseUrl: string
  model: string
  apiKey: string
  keepKey: boolean
}
export type SaveResult = { profile: ModelProfile } | { error: string }
export interface WindowChoice {
  ticket: string
  title: string
}
export interface VisionInput extends WireOptions {
  baseUrl: string
  model: string
  prompt: string
  image: string
}
export type VisionResult = { error: string } | { answer: string }
export type Handoff = {
  goal: string
  kind: 'settings' | 'observe' | 'control' | 'draft'
}
export interface QuickBridge {
  onShow(listener: (recent: string[]) => void): void
  onHide(listener: () => void): void
  loadProfile(): Promise<ModelProfile | null>
  runTask(goal: string, shown: ModelProfile | null): Promise<CommandResult>
  onTaskProgress(listener: (status: string) => void): () => void
  dismiss(): void
  openMain(goal: string, settings: boolean): void
}
export interface DesktopBridge {
  onRecent(listener: (recent: string[]) => void): void
  clearRecent(): void
  onHandoff(listener: (item: Handoff) => void): void
  dialogOpen(open: boolean): void
  shortcut(): Promise<string>
  launch(): void
  onDismiss(listener: () => void): void
  onTaskProgress(listener: (status: string) => void): () => void
  runTask(goal: string, shown: ModelProfile | null): Promise<CommandResult>
  startAgent(ticket: string): Promise<Observation | AgentError>
  previewAgent(): Promise<Observation | AgentError>
  planAgent(goal: string): Promise<Plan | AgentError>
  applyAgent(ticket: string): Promise<Observation | AgentError>
  stopAgent(): Promise<void>
  askImage(input: VisionInput): Promise<VisionResult>
  listWindows(): Promise<WindowChoice[]>
  armWindow(ticket: string): Promise<boolean>
  probe(kind: 'list' | 'probe', input: ProfileInput): Promise<ProbeResult>
  cancelRequest(): Promise<void>
  loadProfile(): Promise<ModelProfile | null>
  saveProfile(profile: ProfileInput): Promise<SaveResult>
}

declare global {
  interface Window {
    byocursor: DesktopBridge
    quick?: QuickBridge
  }
}
export type ProbeResult = { error: string } | { message: string } | { models: string[] }
