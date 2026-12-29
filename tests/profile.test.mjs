import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeBase } from '../src/shared/protocol.ts'
import { prepareProfile, publicProfile } from '../src/main/profile.ts'

const baseUrl = 'https://example.org/v1'
const old = { baseUrl, model: 'a', encryptedKey: 'opaque' }
const input = { baseUrl, model: 'b', apiKey: '', keepKey: true }
const unused = () => assert.fail('encryption not expected')

test('只允许 HTTPS 或回环 HTTP，拒绝 URL 中的认证与查询参数', () => {
  for (const url of [
    'http://example.org',
    'http://localhost.example.org',
    'file:///test',
    'https://user:pwd@example.org',
    baseUrl + '?key=x',
    baseUrl + '#token',
  ]) {
    assert.throws(() => normalizeBase(url))
  }
  assert.equal(normalizeBase('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1')
  assert.equal(normalizeBase('https://EXAMPLE.org/v1///'), baseUrl)
})
test('只有同一地址可保留旧密钥，改域名、路径或端口都清除', async () => {
  assert.equal((await prepareProfile(input, old, unused)).encryptedKey, old.encryptedKey)
  for (const next of ['https://other.org/v1', baseUrl + '/other', 'https://example.org:8888/v1']) {
    assert.equal(
      (await prepareProfile({ ...input, baseUrl: next }, old, unused)).encryptedKey,
      undefined,
    )
  }
  assert.equal(
    (await prepareProfile({ ...input, keepKey: false }, old, unused)).encryptedKey,
    undefined,
  )
})
test('只写入加密器的输出，不向界面返回已存密钥或密文', async () => {
  const record = await prepareProfile({ ...input, apiKey: 'dummy' }, null, async () =>
    Buffer.from('sealed'),
  )
  assert.deepEqual(record, {
    baseUrl,
    model: 'b',
    protocol: 'chat',
    auth: 'bearer',
    encryptedKey: Buffer.from('sealed').toString('base64'),
  })
  assert.deepEqual(publicProfile(record), {
    baseUrl,
    model: 'b',
    hasKey: true,
    protocol: 'chat',
    auth: 'bearer',
  })
})
test('加密失败或模型名称为空时拒绝写入，不回退为明文', async () => {
  await assert.rejects(
    prepareProfile({ ...input, apiKey: 'dummy' }, old, async () => {
      throw Error('failed')
    }),
  )
  await assert.rejects(prepareProfile({ ...input, model: '   ' }, old, unused))
})

test('旧配置默认 Chat；协议或认证变更时不复用已保存密钥', async () => {
  assert.equal(publicProfile(old).protocol, 'chat')
  const switched = await prepareProfile({ ...input, protocol: 'messages' }, old, unused)
  assert.equal(switched.encryptedKey, undefined)
  assert.equal(switched.auth, 'x-api-key')
  const changed = await prepareProfile(
    { ...input, protocol: 'messages', auth: 'bearer' },
    { ...switched, encryptedKey: 'old' },
    unused,
  )
  assert.equal(changed.encryptedKey, undefined)
  await assert.rejects(prepareProfile({ ...input, protocol: 'unknown' }, old, unused))
})
