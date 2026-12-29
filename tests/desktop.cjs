// Run the built app against an isolated profile and a loopback fixture only.
const { app } = require('electron')
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { mkdtempSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const dir = mkdtempSync(join(tmpdir(), 'byocursor-smoke-'))
app.setPath('userData', dir)
app.setPath('sessionData', dir)
delete process.env.ELECTRON_RENDERER_URL
const fixture = 'byocursor-test-only'
const calls = []
const server = createServer((req, res) => {
  calls.push([req.url, req.headers.authorization === `Bearer ${fixture}`])
  req.resume()
  res.setHeader('Content-Type', 'application/json')
  res.end(
    JSON.stringify(
      req.url === '/v1/models'
        ? { data: [{ id: 'mock' }] }
        : { choices: [{ message: { content: 'OK' } }] },
    ),
  )
})
function finish(code) {
  server.closeAllConnections()
  server.close()
  app.exit(code)
}
setTimeout(() => {
  console.error('Desktop check timed out')
  finish(1)
}, 30000)
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      const run = (fn, ...args) =>
        win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`)
      assert.equal(await run(() => typeof window.require), 'undefined')
      assert.equal(await run(() => !!document.querySelector('button.capture')), true)
      assert.equal(await run(() => window.byocursor.loadProfile()), null)
      console.log('PASS renderer, isolated preload and fresh profile')
      const form = {
        model: 'mock',
        baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
        apiKey: fixture,
        keepKey: false,
      }
      const saved = await run((input) => window.byocursor.saveProfile(input), form)
      assert.equal(saved.profile?.hasKey, true, 'OS encryption unavailable')
      assert.ok(!readFileSync(join(dir, 'model.json'), 'utf8').includes(fixture))
      assert.deepEqual(await run(() => window.byocursor.loadProfile()), saved.profile)
      assert.equal(calls.length, 0)
      console.log('PASS encrypted save without network')
      const profile = { ...form, apiKey: '', keepKey: true }
      const probe = (type, data) => window.byocursor.probe(type, data)
      assert.deepEqual(await run(probe, 'list', profile), { models: ['mock'] })
      assert.ok((await run(probe, 'probe', profile)).message)
      assert.deepEqual(calls, [
        ['/v1/models', true],
        ['/v1/chat/completions', true],
      ])
      console.log('PASS decryption, model list and text probe on loopback')
      finish(0)
    } catch (error) {
      console.error('FAIL desktop check:', error.message)
      finish(1)
    }
  })
})
server.listen(0, '127.0.0.1', () => require('../out/main/index.js'))
