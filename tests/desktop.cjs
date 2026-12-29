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
  const messages = req.url.startsWith('/api/anthropic/')
  const validAuth = messages
    ? req.headers['x-api-key'] === fixture &&
      !req.headers.authorization &&
      !!req.headers['anthropic-version']
    : req.headers.authorization === `Bearer ${fixture}` && !req.headers['x-api-key']
  calls.push([req.url, validAuth])
  req.resume()
  res.setHeader('Content-Type', 'application/json')
  res.end(
    JSON.stringify(
      req.url.endsWith('/v1/models')
        ? { data: [{ id: 'mock' }] }
        : messages
          ? { content: [{ type: 'text', text: 'OK' }] }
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
      const baseUrl = new URL('/api/anthropic', form.baseUrl).href
      const preview = await run(
        async (url, key) => {
          document.querySelector('button.model').click()
          const dialog = document.querySelector('#model-title').closest('dialog')
          const fill = (selector, value) => {
            const input = dialog.querySelector(selector)
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
          }
          fill('input[type=url]', 'http://example.org')
          await Promise.resolve()
          const invalidBlocked =
            !dialog.querySelector('.endpoint') && dialog.querySelector('button.primary').disabled
          fill('input[type=url]', url)
          fill('#model-id', 'mock-vision')
          fill('input[type=password]', key)
          const buttons = [...dialog.querySelectorAll('.protocol button')]
          buttons.find((b) => b.textContent.trim() === 'Messages').click()
          await Promise.resolve()
          return {
            invalidBlocked,
            selectCount: dialog.querySelectorAll('select').length,
            authCollapsed: !!dialog.querySelector('details:not([open]) select'),
            url: dialog.querySelector('input[type=url]').value,
            model: dialog.querySelector('#model-id').value,
            endpoint: dialog.querySelector('.endpoint bdi')?.textContent,
            auth: dialog.querySelector('details select').value,
          }
        },
        baseUrl,
        fixture,
      )
      assert.deepEqual(preview, {
        invalidBlocked: true,
        selectCount: 1,
        authCollapsed: true,
        url: baseUrl,
        model: 'mock-vision',
        endpoint: baseUrl + '/v1/messages',
        auth: 'x-api-key',
      })
      await run(
        () =>
          new Promise((resolve) => {
            const dialog = document.querySelector('#model-title').closest('dialog')
            dialog.addEventListener('close', () => resolve(true), { once: true })
            dialog.querySelector('button.primary').click()
          }),
      )
      const messages = await run(() => window.byocursor.loadProfile())
      assert.deepEqual(messages, {
        baseUrl,
        model: 'mock-vision',
        protocol: 'messages',
        auth: 'x-api-key',
        hasKey: true,
      })
      assert.equal(calls.length, 2, 'editing and saving should not contact the server')
      const data = { ...messages, apiKey: '', keepKey: true }
      assert.deepEqual(await run(probe, 'list', data), { models: ['mock'] })
      assert.ok((await run(probe, 'probe', data)).message)
      assert.deepEqual(calls.slice(2), [
        ['/api/anthropic/v1/models', true],
        ['/api/anthropic/v1/messages', true],
      ])
      console.log(
        'PASS manual protocol selection, URL preview, Messages save and loopback requests',
      )
      finish(0)
    } catch (error) {
      console.error('FAIL desktop check:', error.message)
      finish(1)
    }
  })
})
server.listen(0, '127.0.0.1', () => require('../out/main/index.js'))
