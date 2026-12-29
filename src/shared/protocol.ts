export type Protocol = 'chat' | 'messages'
export type Auth = 'bearer' | 'x-api-key'
export interface WireOptions {
  protocol?: Protocol
  auth?: Auth
}

// Profiles written before protocol selection used Chat Completions with Bearer.
export function wireOptions({ protocol = 'chat', auth }: WireOptions) {
  if (protocol !== 'chat' && protocol !== 'messages') throw Error('Invalid protocol')
  if (auth !== undefined && auth !== 'bearer' && auth !== 'x-api-key') throw Error('Invalid auth')
  return { protocol, auth: auth ?? (protocol === 'messages' ? 'x-api-key' : 'bearer') }
}

export function normalizeBase(input: string): string {
  const url = new URL(input.trim())
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw Error('protocol')
  if (url.username || url.password || /[?#]/.test(url.href)) throw Error('credentials')
  return url.href.replace(/\/+$/, '')
}

export function endpoints(baseUrl: string, options: WireOptions) {
  const { protocol } = wireOptions(options)
  const url = new URL(baseUrl.trim())
  const path = url.pathname.replace(/\/+$/, '')
  const explicitChat = path.endsWith('/chat/completions')
  const explicitMessages = path.endsWith('/messages')
  if ((protocol === 'chat' && explicitMessages) || (protocol === 'messages' && explicitChat))
    throw Error('Endpoint mismatch')
  let prefix = path.replace(/\/(chat\/completions|messages)$/, '')
  if (protocol === 'messages' && !explicitMessages && !prefix.endsWith('/v1')) prefix += '/v1'
  const root = url.origin + prefix
  return {
    generate: root + (protocol === 'messages' ? '/messages' : '/chat/completions'),
    models: root + '/models',
  }
}

export function sameTarget(
  a: WireOptions & { baseUrl: string },
  b: WireOptions & { baseUrl: string },
) {
  const left = wireOptions(a),
    right = wireOptions(b)
  return a.baseUrl === b.baseUrl && left.protocol === right.protocol && left.auth === right.auth
}
