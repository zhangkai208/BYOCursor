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
const liveNote = process.argv.includes('--notepad')
let noteTest = ''
const ids = [
  'mock',
  'mock-vision',
  'mock-vision-fast',
  'other',
  ...Array.from({ length: 10 }, (_, i) => 'test-' + i),
]
const server = createServer((req, res) => {
  const messages = req.url.startsWith('/api/anthropic/')
  const validAuth = messages
    ? req.headers['x-api-key'] === fixture &&
      !req.headers.authorization &&
      !!req.headers['anthropic-version']
    : req.headers.authorization === `Bearer ${fixture}` && !req.headers['x-api-key']
  calls.push([req.url, validAuth])
  req.resume()
  if (noteTest === 'cancel') return
  if (noteTest === 'write') {
    const text = JSON.stringify({
      action: 'write_note',
      text: 'BYOCursor · 记事本执行验证\n这是一份本地模拟模型生成的草稿。\n已完成：新建标签页、写入中文。',
    })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ content: [{ type: 'text', text }] }))
    return
  }
  res.setHeader('Content-Type', 'application/json')
  res.end(
    JSON.stringify(
      req.url.endsWith('/v1/models')
        ? { data: ids.map((id) => ({ id })) }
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
      assert.deepEqual(await run(probe, 'list', profile), { models: ids })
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
      assert.deepEqual(await run(probe, 'list', data), { models: ids })
      assert.ok((await run(probe, 'probe', data)).message)
      assert.deepEqual(calls.slice(2), [
        ['/api/anthropic/v1/models', true],
        ['/api/anthropic/v1/messages', true],
      ])
      console.log(
        'PASS manual protocol selection, URL preview, Messages save and loopback requests',
      )
      await run(async () => {
        document.querySelector('button.model').click()
        await Promise.resolve()
        document.querySelector('.model-row .test').click()
        while (!document.querySelector('.model-row .toggle')) {
          if (document.querySelector('dialog[open] [role=alert]'))
            throw Error('Failed to load model list')
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        document.querySelector('.model-row .toggle').click()
      })
      const picker = await run(async () => {
        const input = document.querySelector('#model-id')
        const options = () =>
          [...document.querySelectorAll('#available-models [role=option]')].map((o) =>
            o.textContent.trim(),
          )
        const type = async (value) => {
          input.value = value
          input.dispatchEvent(new Event('input', { bubbles: true }))
          await Promise.resolve()
        }
        const press = async (key) => {
          input.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
          )
          await Promise.resolve()
        }
        const list = document.querySelector('#available-models')
        const bounds = list.getBoundingClientRect()
        const all = options()
        const fits =
          bounds.top >= input.closest('dialog').getBoundingClientRect().top &&
          bounds.bottom < input.getBoundingClientRect().top &&
          list.scrollHeight > list.clientHeight
        const selected = list.querySelector('[aria-selected=true]').textContent.trim()
        await type('VISION')
        const filtered = options()
        await press('ArrowDown')
        await press('ArrowDown')
        await press('Enter')
        const keyboard = input.value
        document.querySelector('.model-row .toggle').click()
        await Promise.resolve()
        const reopened = document.querySelector('#available-models')
        reopened.scrollTop = reopened.scrollHeight
        const last = reopened.lastElementChild
        const atEnd =
          reopened.scrollTop > 0 &&
          last.getBoundingClientRect().bottom <= reopened.getBoundingClientRect().bottom
        last.click()
        await Promise.resolve()
        const mouse = input.value
        await type('custom-id')
        const empty =
          options().length === 0 && !!document.querySelector('#available-models [role=status]')
        await press('Escape')
        const dismissed =
          !document.querySelector('#available-models') && input.closest('dialog').open
        return {
          all,
          fits,
          selected,
          filtered,
          keyboard,
          atEnd,
          mouse,
          empty,
          dismissed,
          manual: input.value,
        }
      })
      assert.deepEqual(picker, {
        all: ids,
        fits: true,
        selected: 'mock-vision',
        filtered: ['mock-vision', 'mock-vision-fast'],
        keyboard: 'mock-vision-fast',
        atEnd: true,
        mouse: ids.at(-1),
        empty: true,
        dismissed: true,
        manual: 'custom-id',
      })
      assert.deepEqual(calls.slice(4), [['/api/anthropic/v1/models', true]])
      console.log('PASS full model list, scrolling, filtering, keyboard, click and manual ID')
      // Exercise video, canvas and paste using synthetic content, not the system clipboard or windows.
      require('electron').desktopCapturer.getSources = async () => [
        { id: 'window:123:0', name: 'Test' },
      ]
      const frames = await run(async () => {
        const waitFor = async (selector) => {
          for (let i = 0; i < 250; i++) {
            const element = document.querySelector(selector)
            if (element) return element
            await new Promise((resolve) => setTimeout(resolve, 20))
          }
          throw Error('Missing ' + selector)
        }
        document.querySelector('#model-title').closest('dialog').close()
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 480
        const ctx = canvas.getContext('2d')
        const draw = (color) => {
          ctx.fillStyle = color
          ctx.fillRect(0, 0, 640, 480)
          ctx.fillStyle = 'white'
          ctx.fillRect(210, 120, 12, 15)
        }
        const tracks = []
        navigator.mediaDevices.getDisplayMedia = async () => {
          draw('black')
          const stream = canvas.captureStream(30)
          tracks.push(stream.getVideoTracks()[0])
          if (tracks.length === 2) setTimeout(() => draw('seagreen'), 140)
          return stream
        }
        document.querySelector('.modes button:last-child').click()
        await Promise.resolve()
        document.querySelector('button.capture').click()
        const pick = async () => (await waitFor('.vision .windows button')).click()
        const refresh = () => document.querySelector('.vision .toolbar button').click()
        await pick()
        const alert = await waitFor('.vision [role=alert]')
        const blocked =
          alert.textContent.includes('黑屏') && !document.querySelector('.vision .actions')
        refresh()
        await pick()
        const shot = await waitFor('.vision .shot img')
        await shot.decode()
        const recovered = shot.naturalWidth === 640 && shot.naturalHeight === 480
        refresh()
        await waitFor('.vision .windows button')
        const paste = async (color) => {
          draw(color)
          const blob = await new Promise((resolve) => canvas.toBlob(resolve))
          const data = new DataTransfer()
          data.items.add(new File([blob], 'image.png', { type: 'image/png' }))
          window.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData: data, cancelable: true }),
          )
        }
        await paste('black')
        const refused = (await waitFor('.vision [role=alert]')).textContent.includes('全黑')
        await paste('teal')
        const pasted = (await waitFor('.vision .shot img')).src.startsWith(
          'data:image/jpeg;base64,',
        )
        return {
          blocked,
          recovered,
          refused,
          pasted,
          tracks: tracks.map((track) => track.readyState),
        }
      })
      assert.deepEqual(frames, {
        blocked: true,
        recovered: true,
        refused: true,
        pasted: true,
        tracks: ['ended', 'ended'],
      })
      assert.equal(calls.length, 5, 'previews must stay local')
      console.log(
        'PASS black window blocked, delayed frame recovered, tracks stopped and synthetic image paste',
      )
      await run(async () => {
        document.querySelector('dialog.vision').close()
        document.querySelector('.modes button:first-child').click()
        await Promise.resolve()
        document.querySelector('.examples button').click()
      })
      win.focus()
      const task = async (cancel) => {
        const count = calls.length
        await run(() => document.querySelector('.run-note').click())
        if (cancel) {
          for (let i = 0; i < 50 && calls.length === count; i++)
            await new Promise((resolve) => setTimeout(resolve, 20))
          assert.equal(calls.length, count + 1, 'expected request to mock server')
          assert.ok(require('electron').globalShortcut.isRegistered('Control+Alt+F8'))
          await run(() => document.querySelector('.stop-task').click())
        }
        const result = await run(async () => {
          for (let i = 0; i < 500; i++) {
            const status = document.querySelector('.task-info p')
            if (status && !document.querySelector('.stop-task'))
              return {
                message: status.textContent,
                steps: document.querySelectorAll('.task-info li').length,
              }
            await new Promise((resolve) => setTimeout(resolve, 40))
          }
          throw Error('Task timed out')
        })
        assert.ok(!require('electron').globalShortcut.isRegistered('Control+Alt+F8'))
        return result
      }
      noteTest = 'cancel'
      assert.match((await task(true)).message, /取消/)
      noteTest = 'reject'
      const rejected = await task(false)
      assert.equal(rejected.steps, 1)
      assert.match(rejected.message, /未操作电脑/)
      console.log('PASS stop, shortcut cleanup and rejected model output before desktop action')
      if (liveNote) {
        noteTest = 'write'
        const result = await task(false)
        console.log(result)
        assert.match(result.message, /已写入并核对/)
        assert.equal(result.steps, 5)
        console.log('PASS real Windows Notepad using loopback model only')
      }
      finish(0)
    } catch (error) {
      console.error('FAIL desktop check:', error.message)
      finish(1)
    }
  })
})
server.listen(0, '127.0.0.1', () => require('../out/main/index.js'))
