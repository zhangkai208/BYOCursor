import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chat, connection, listModels, messageFor } from '../src/main/provider.ts'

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
