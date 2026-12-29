export interface ModelProfile {
  baseUrl: string
  model: string
  hasKey: boolean
}
export interface ProfileInput {
  baseUrl: string
  model: string
  apiKey: string
  keepKey: boolean
}
export type SaveResult = { profile: ModelProfile } | { error: string }
export interface DesktopBridge {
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
