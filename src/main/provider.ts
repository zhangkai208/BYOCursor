import {
  endpoints,
  normalizeBase,
  sameTarget,
  wireOptions,
  type WireOptions,
} from '../shared/protocol.ts'
import type { ProfileInput } from '../shared/types'
import type { StoredProfile } from './profile.ts'

export type RequestKind = 'list' | 'probe' | 'vision' | 'note'
export type ImageQuestion = { prompt: string; image: string }
export type Connection = WireOptions & { baseUrl: string; model: string; key: string }

// Never send raw transport errors, response bodies or provider messages through IPC.
class ServiceError extends Error {}
export function messageFor(error: unknown) {
  if (error instanceof ServiceError) return error.message
  if (error instanceof Error && error.name === 'TimeoutError')
    return '请求超时，请检查服务或稍后重试。'
  return '无法连接模型服务，请检查网络、证书和服务地址。'
}

export async function connection(
  input: ProfileInput,
  saved: StoredProfile | null,
  decrypt: (encrypted: string) => Promise<string>,
  requireModel = true,
): Promise<Connection> {
  if (
    !input ||
    typeof input.baseUrl !== 'string' ||
    input.baseUrl.length > 2048 ||
    typeof input.model !== 'string' ||
    input.model.length > 256 ||
    (requireModel && !input.model.trim()) ||
    typeof input.apiKey !== 'string' ||
    input.apiKey.length > 8192 ||
    typeof input.keepKey !== 'boolean'
  ) {
    throw new ServiceError('请检查服务地址和模型名称。')
  }
  let baseUrl: string
  try {
    baseUrl = normalizeBase(input.baseUrl)
  } catch {
    throw new ServiceError('请使用 HTTPS 地址或本机 HTTP 地址，不要包含账号、查询参数或片段。')
  }
  try {
    endpoints(baseUrl, input)
  } catch {
    throw new ServiceError('请求路径与所选协议不匹配，请检查地址和协议。')
  }
  const target = { baseUrl, ...wireOptions(input) }
  let key = input.apiKey.trim()
  if (!key && input.keepKey && saved?.encryptedKey && sameTarget(target, saved)) {
    try {
      key = await decrypt(saved.encryptedKey)
    } catch {
      throw new ServiceError('无法读取已保存的 Key，请重新输入。')
    }
  }
  return { ...target, model: input.model.trim(), key }
}

async function readJson(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) throw new ServiceError('接口没有返回数据。')
  const decoder = new TextDecoder()
  let size = 0,
    text = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 4 * 1024 * 1024) {
      await reader.cancel()
      throw new ServiceError('响应过大，已停止读取。')
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    throw new ServiceError('响应不是有效 JSON，请检查是否填入了网页地址。')
  }
}

async function request(
  config: Connection,
  kind: RequestKind,
  signal: AbortSignal,
  image?: ImageQuestion,
  instruction?: string,
) {
  const listing = kind === 'list'
  const { protocol, auth } = wireOptions(config)
  const messages = protocol === 'messages'
  const urls = endpoints(config.baseUrl, config)
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (messages) headers['anthropic-version'] = '2023-06-01'
  if (config.key) {
    if (auth === 'x-api-key') headers['x-api-key'] = config.key
    else headers.Authorization = `Bearer ${config.key}`
  }
  if (!listing) headers['Content-Type'] = 'application/json'
  const content = image
    ? [
        { type: 'text', text: image.prompt },
        messages
          ? {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/jpeg',
                data: image.image.slice('data:image/jpeg;base64,'.length),
              },
            }
          : { type: 'image_url', image_url: { url: image.image } },
      ]
    : (instruction ?? '请只回复 OK。')
  const response = await fetch(listing ? urls.models : urls.generate, {
    method: listing ? 'GET' : 'POST',
    redirect: 'manual',
    headers,
    signal,
    body: listing
      ? undefined
      : JSON.stringify({
          model: config.model,
          stream: false,
          ...(messages ? { max_tokens: kind === 'probe' ? 128 : 2048 } : {}),
          messages: [{ role: 'user', content }],
        }),
  })
  if (!response.ok) {
    await response.body?.cancel()
    const status = response.status
    if (status >= 300 && status < 400)
      throw new ServiceError('服务要求重定向，已阻止。请填写最终 API 地址。')
    const hint =
      status === 401 || status === 403
        ? '请检查 API Key、模型权限及高级设置中的认证方式。'
        : status === 429
          ? '请求受限，请检查额度或稍后重试。'
          : listing
            ? '无法获取列表，可手动填写模型名称。'
            : kind === 'vision'
              ? '请检查模型是否支持图片输入。'
              : '请检查地址和模型名称。'
    throw new ServiceError(`HTTP ${status} · ${hint}`)
  }
  return readJson(response)
}

export async function listModels(config: Connection, signal: AbortSignal): Promise<string[]> {
  const result = await request(config, 'list', signal)
  const ids = new Set<string>()
  if (Array.isArray(result?.data))
    for (const entry of result.data) {
      const id = entry?.id
      if (
        typeof id === 'string' &&
        id.trim() &&
        id.length <= 256 &&
        !id.includes('\n') &&
        (!config.key || !id.includes(config.key))
      )
        ids.add(id.trim())
    }
  if (!ids.size) throw new ServiceError('未获取到模型列表，请手动填写模型名称。')
  return [...ids].sort().slice(0, 2000)
}

export async function chat(
  config: Connection,
  signal: AbortSignal,
  image?: ImageQuestion,
): Promise<string> {
  const result = await request(config, image ? 'vision' : 'probe', signal, image)
  const answer = answerText(config, result)
  if (!image) return '文本连接成功，不代表模型支持图片。'
  return answer.slice(0, 16000)
}

function answerText(config: Connection, result: any): string {
  const answer =
    config.protocol === 'messages'
      ? Array.isArray(result?.content)
        ? result.content
            .flatMap((block: unknown) => {
              if (
                block &&
                typeof block === 'object' &&
                'type' in block &&
                block.type === 'text' &&
                'text' in block &&
                typeof block.text === 'string'
              )
                return [block.text]
              return []
            })
            .join('\n')
        : undefined
      : result?.choices?.[0]?.message?.content
  if (typeof answer !== 'string' || !answer.trim())
    throw new ServiceError('没有收到文本回答，请检查接口协议与模型名称。')
  return (config.key ? answer.replaceAll(config.key, '[已隐藏]') : answer).trim()
}

export async function planNote(config: Connection, task: string, signal: AbortSignal) {
  const instruction = [
    '你只能为 Windows 记事本的新空白标签页撰写纯文本。根据用户要求完成正文，不要声称已经操作电脑。',
    '只输出单个 JSON 对象，不加 Markdown。能完成时返回 {"action":"write_note","text":"正文"}。',
    '若任务需要读取已有资料、运行命令、保存文件、操作其他软件或发送消息，返回 {"action":"unsupported"}。',
    '用户任务：' + JSON.stringify(task),
  ].join('\n')
  const result = await request(config, 'note', signal, undefined, instruction)
  const raw = answerText(config, result)
  let action
  try {
    action = JSON.parse(raw)
  } catch {
    throw new ServiceError('模型没有返回有效的记事本指令，未操作电脑。请换用支持 JSON 输出的模型。')
  }
  if (action?.action === 'unsupported')
    throw new ServiceError('当前只能新建记事本文稿，不支持此任务。')
  if (
    action?.action !== 'write_note' ||
    Object.keys(action).length !== 2 ||
    typeof action.text !== 'string' ||
    !action.text.trim() ||
    action.text.length > 8000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(action.text) ||
    /[\uD800-\uDFFF]/u.test(action.text)
  )
    throw new ServiceError('模型指令不符合要求或正文超过 8000 字符，未操作电脑。')
  return action.text as string
}
