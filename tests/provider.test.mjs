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
