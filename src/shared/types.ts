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
export type NoteStage = 'planning' | 'opening' | 'ready' | 'writing' | 'verifying'
export type NoteResult = { written: number } | { error: string }
export interface DesktopBridge {
  runNote(task: string, target: ModelProfile): Promise<NoteResult>
  onNoteStage(callback: (stage: NoteStage) => void): () => void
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
  }
}
export type ProbeResult = { error: string } | { message: string } | { models: string[] }
