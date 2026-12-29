import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chat, connection, listModels, messageFor, planNote } from '../src/main/provider.ts'

async function service(t, respond) {
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    respond(req, res, body ? JSON.parse(body) : null)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    model: 'fixture',
    key: 'fake-key',
  }
}
const signal = () => AbortSignal.timeout(3000)
test('只有明确保留且地址匹配才解密旧 Key，临时 Key 优先', async () => {
  const saved = { baseUrl: 'https://example.org/v1', model: 'm', encryptedKey: 'cipher' }
  const input = { baseUrl: saved.baseUrl, model: 'm', apiKey: '', keepKey: true }
  const never = () => assert.fail('unexpected decryption')
  assert.equal((await connection(input, saved, async () => 'fixture')).key, 'fixture')
  for (const options of [{ keepKey: false }, { baseUrl: 'https://example.org/other' }])
    assert.equal((await connection({ ...input, ...options }, saved, never)).key, '')
  assert.equal((await connection({ ...input, apiKey: 'new' }, saved, never)).key, 'new')
  await assert.rejects(connection({ ...input, baseUrl: 'http://example.org' }, saved, never))
})
test('本机模拟服务：模型去重、无 Key 模式、连接测试只发固定文本', async (t) => {
  const seen = []
  const config = await service(t, (req, res, body) => {
    seen.push([req.method, req.url, req.headers.authorization, body])
    res.end(
      JSON.stringify(
        body
          ? { choices: [{ message: { content: 'OK' } }] }
          : { data: [{ id: 'z' }, { id: 'z' }, { id: 'a' }, {}] },
      ),
    )
  })
  assert.deepEqual(await listModels({ ...config, key: '' }, signal()), ['a', 'z'])
  assert.match(await chat(config, signal()), /文本连接成功/)
  assert.deepEqual(seen[0], ['GET', '/v1/models', undefined, null])
  assert.deepEqual(seen[1], [
    'POST',
    '/v1/chat/completions',
    'Bearer fake-key',
    { model: 'fixture', stream: false, messages: [{ role: 'user', content: '请只回复 OK。' }] },
  ])
})
test('拒绝重定向，不回显上游错误或密钥', async (t) => {
  let hits = 0
  const config = await service(t, (_, res) => {
    hits++
    res.writeHead(hits === 1 ? 307 : 401, { location: '/target' })
    res.end('fake-key')
  })
  await assert.rejects(listModels(config, signal()), /重定向/)
  assert.equal(hits, 1)
  await assert.rejects(
    chat(config, signal()),
    (e) => messageFor(e).includes('401') && !messageFor(e).includes('fake-key'),
  )
})
test('拒绝伪成功响应，支持主动取消', async (t) => {
  const config = await service(t, (_, res) => res.end('{}'))
  await assert.rejects(chat(config, signal()), /没有收到/)
  await assert.rejects(listModels(config, signal()), /手动/)
  await assert.rejects(chat(config, AbortSignal.abort()), { name: 'AbortError' })
})
import { validQuestion } from '../src/main/vision.ts'

test('只有预览目标一致、非空问题和大小受限的 JPEG 才可以进入发送确认', () => {
  const saved = { baseUrl: 'https://example.org/v1', model: 'm' }
  const input = { ...saved, prompt: '识别订单号', image: 'data:image/jpeg;base64,/9j/2Q==' }
  assert.ok(validQuestion(input, saved))
  for (const change of [
    { prompt: ' ' },
    { baseUrl: 'https://other.org' },
    { model: 'other' },
    { image: 'https://example.org/x' },
    { image: input.image + 'A'.repeat(4194304) },
  ])
    assert.ok(!validQuestion({ ...input, ...change }, saved))
})
test('视觉请求只带一张合成图和问题，不附加窗口标题或历史，回答不执行', async (t) => {
  const image = 'data:image/jpeg;base64,/9j/2Q=='
  let sent
  const config = await service(t, (_, res, body) => {
    sent = body
    res.end(JSON.stringify({ choices: [{ message: { content: '<button>fake-key</button>' } }] }))
  })
  const answer = await chat(config, signal(), { image, prompt: '这里是什么？' })
  assert.equal(answer, '<button>[已隐藏]</button>')
  assert.deepEqual(sent.messages, [
    {
      role: 'user',
      content: [
        { type: 'text', text: '这里是什么？' },
        { type: 'image_url', image_url: { url: image } },
      ],
    },
  ])
})
import { endpoints } from '../src/shared/protocol.ts'
test('路径拼接仅取决于用户选择，不猜测域名；完整端点不重复添加', () => {
  const prefix = 'https://example.org/api/anthropic'
  for (const suffix of ['', '/', '/v1', '/v1/', '/v1/messages']) {
    assert.deepEqual(endpoints(prefix + suffix, { protocol: 'messages' }), {
      generate: prefix + '/v1/messages',
      models: prefix + '/v1/models',
    })
  }
  assert.equal(endpoints(prefix, { protocol: 'chat' }).generate, prefix + '/chat/completions')
  assert.equal(
    endpoints(prefix + '/chat/completions', { protocol: 'chat' }).models,
    prefix + '/models',
  )
  assert.throws(() => endpoints(prefix + '/v1/messages', { protocol: 'chat' }))
  assert.throws(() => endpoints(prefix + '/chat/completions', { protocol: 'messages' }))
})
test('Messages 本机模拟：列表、固定测试文本、单张 JPEG 和多段纯文本回答', async (t) => {
  const calls = []
  const serviceConfig = await service(t, (req, res, body) => {
    calls.push({ path: req.url, headers: req.headers, body })
    res.end(
      JSON.stringify(
        body
          ? {
              content: [
                { type: 'thinking', text: 'hidden' },
                { type: 'text', text: '一' },
                { type: 'tool_use', name: 'skip' },
                { type: 'text', text: '二' },
              ],
            }
          : { data: [{ id: 'mock' }] },
      ),
    )
  })
  const config = {
    ...serviceConfig,
    protocol: 'messages',
    baseUrl: serviceConfig.baseUrl.replace(/v1$/, 'api/anthropic'),
  }
  assert.deepEqual(await listModels(config, signal()), ['mock'])
  assert.match(await chat(config, signal()), /文本连接成功/)
  assert.equal(
    await chat(config, signal(), { prompt: '读图', image: 'data:image/jpeg;base64,/9j/2Q==' }),
    '一\n二',
  )
  assert.deepEqual(
    calls.map((c) => c.path),
    ['/api/anthropic/v1/models', '/api/anthropic/v1/messages', '/api/anthropic/v1/messages'],
  )
  for (const call of calls) {
    assert.equal(call.headers['anthropic-version'], '2023-06-01')
    assert.equal(call.headers['x-api-key'], 'fake-key')
    assert.equal(call.headers.authorization, undefined)
  }
  assert.equal(calls[1].body.messages[0].content, '请只回复 OK。')
  assert.ok(calls[2].body.max_tokens > 0)
  assert.deepEqual(calls[2].body.messages[0].content, [
    { type: 'text', text: '读图' },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/2Q==' } },
  ])
})
test('Messages 允许显式 Bearer，失败不重试也不改协议', async (t) => {
  let calls = 0,
    headers
  const config = await service(t, (req, res) => {
    calls++
    headers = req.headers
    res.writeHead(401)
    res.end()
  })
  await assert.rejects(chat({ ...config, protocol: 'messages', auth: 'bearer' }, signal()), /401/)
  assert.equal(calls, 1)
  assert.equal(headers.authorization, 'Bearer fake-key')
  assert.equal(headers['x-api-key'], undefined)
})
test('协议变更时不解密原密钥，旧截图预览不能使用新协议发送', async () => {
  const saved = { baseUrl: 'https://example.org/v1', model: 'mock', encryptedKey: 'cipher' }
  const input = { ...saved, protocol: 'messages', apiKey: '', keepKey: true }
  assert.equal((await connection(input, saved, () => assert.fail())).key, '')
  assert.ok(
    !validQuestion({ ...input, prompt: 'hi', image: 'data:image/jpeg;base64,/9j/2Q==' }, saved),
  )
})

for (const protocol of ['messages', 'chat']) {
  test(`${protocol}：只发送任务文字，正文保留换行和特殊字符，不发送图片`, async (t) => {
    const text = '第一段 📝\n{ENTER} %PATH% $(echo hello)'
    const content = JSON.stringify({ action: 'write_note', text })
    const config = await service(t, (req, res, body) => {
      assert.equal(typeof body.messages[0].content, 'string')
      assert.ok(body.messages[0].content.includes('给我写篇短文'))
      assert.equal(req.url, protocol === 'messages' ? '/v1/messages' : '/v1/chat/completions')
      res.end(
        JSON.stringify(
          protocol === 'messages'
            ? { content: [{ type: 'text', text: content }] }
            : { choices: [{ message: { content } }] },
        ),
      )
    })
    assert.equal(await planNote({ ...config, protocol }, '给我写篇短文', signal()), text)
  })
}

test('拒绝非 JSON、未知操作、附带路径、控制字符和过长正文', async (t) => {
  const responses = [
    '普通回答',
    'null',
    { action: 'unsupported' },
    { action: 'exec', text: 'x' },
    { action: 'write_note', text: 'a', path: 'x' },
    ...['', 'a\0b', '\ud800', 'x'.repeat(8001)].map((text) => ({ action: 'write_note', text })),
  ]
  let content
  const config = await service(t, (_, res) =>
    res.end(JSON.stringify({ choices: [{ message: { content } }] })),
  )
  for (const response of responses) {
    content = typeof response === 'string' ? response : JSON.stringify(response)
    await assert.rejects(planNote(config, '任务', signal()), /未操作电脑|不支持此任务/)
  }
})
