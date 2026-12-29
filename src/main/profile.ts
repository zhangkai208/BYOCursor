import type { ModelProfile, ProfileInput } from '../shared/types'

export interface StoredProfile {
  baseUrl: string
  model: string
  encryptedKey?: string
}

export function publicProfile({ baseUrl, model, encryptedKey }: StoredProfile): ModelProfile {
  return { baseUrl, model, hasKey: Boolean(encryptedKey) }
}

export function normalizeBase(input: string): string {
  const url = new URL(input.trim())
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw Error('protocol')
  if (url.username || url.password || /[?#]/.test(url.href)) throw Error('credentials')
  return url.href.replace(/\/+$/, '')
}

export async function prepareProfile(
  input: ProfileInput,
  previous: StoredProfile | null,
  encrypt: (key: string) => Promise<Buffer>,
): Promise<StoredProfile> {
  if (
    !input ||
    typeof input.baseUrl !== 'string' ||
    typeof input.model !== 'string' ||
    typeof input.apiKey !== 'string' ||
    typeof input.keepKey !== 'boolean' ||
    !input.model.trim() ||
    input.model.length > 256 ||
    input.apiKey.length > 8192 ||
    input.baseUrl.length > 2048
  ) {
    throw Error('invalid model config')
  }
  const baseUrl = normalizeBase(input.baseUrl)
  const model = input.model.trim()
  const result: StoredProfile = { baseUrl, model }
  const key = input.apiKey.trim()
  if (key) result.encryptedKey = (await encrypt(key)).toString('base64')
  else if (input.keepKey && previous?.baseUrl === baseUrl)
    result.encryptedKey = previous.encryptedKey
  return result
}
