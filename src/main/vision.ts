import { sameTarget } from '../shared/protocol.ts'
import type { ModelProfile, VisionInput } from '../shared/types'
import type { StoredProfile } from './profile'

export function validQuestion(value: VisionInput, saved: StoredProfile | ModelProfile | null) {
  return Boolean(
    saved &&
      value &&
      sameTarget(saved, value) &&
      saved.model === value.model &&
      typeof value.prompt === 'string' &&
      value.prompt.trim() &&
      value.prompt.length <= 3000 &&
      typeof value.image === 'string' &&
      value.image.length <= 4 * 1024 * 1024 &&
      /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value.image),
  )
}
