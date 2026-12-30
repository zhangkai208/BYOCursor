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
let modelReply = 'OK'
const replies = []
const bodies = []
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
  const reply = replies.shift() ?? modelReply
  let body = ''
  req.on('data', (chunk) => {
    body += chunk
  })
  req.on('end', () => {
    if (body) bodies.push(JSON.parse(body).messages[0].content)
  })
  res.setHeader('Content-Type', 'application/json')
  res.end(
    JSON.stringify(
      req.url.endsWith('/v1/models')
        ? { data: ids.map((id) => ({ id })) }
        : messages
          ? { content: [{ type: 'text', text: reply }] }
          : { choices: [{ message: { content: reply } }] },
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
      assert.equal(await run(() => !!document.querySelector('button.control')), true)
      assert.equal(await run(() => window.byocursor.loadProfile()), null)
      console.log('PASS renderer, isolated preload and fresh profile')
      // Keep app launches and URLs inside the test; no user installation or browser needed.
      const { shell } = require('electron')
      const cp = require('node:child_process')
      const fs = require('node:fs/promises')
      const { EventEmitter } = require('node:events')
      const originals = [shell.openExternal, shell.openPath, cp.spawn, fs.stat, app.getPath]
      const opened = []
      try {
        shell.openExternal = async (url) => {
          opened.push(url)
        }
        shell.openPath = async (path) => {
          opened.push(path)
          return ''
        }
        fs.stat = async (path) => ({
          isFile: () => path.endsWith('chrome.exe'),
          isDirectory: () => !path.endsWith('.exe'),
        })
        cp.spawn = (file, args, options) => {
          opened.push({ file, args, options })
          const child = new EventEmitter()
          child.unref = () => {}
          queueMicrotask(() => child.emit('spawn'))
          return child
        }
        const receipt = await run(async () => {
          const input = document.querySelector('textarea[aria-label="任务描述"]')
          input.value = '帮我用 Chrome 打开 GitHub 搜索 Electron 桌面应用相关的开源项目'
          input.dispatchEvent(new Event('input'))
          await Promise.resolve()
          for (const init of [{ isComposing: true }, { shiftKey: true }, {}])
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...init }))
          for (let i = 0; i < 100; i++) {
            if (document.querySelector('.result'))
              return document.querySelector('.result').textContent
            await new Promise((resolve) => setTimeout(resolve, 15))
          }
        })
        assert.match(receipt, /Chrome → GitHub/)
        assert.equal(opened.length, 1)
        assert.match(opened[0].file, /Google\\Chrome\\Application\\chrome.exe$/i)
        assert.equal(opened[0].options.shell, false)
        assert.equal(opened[0].args.length, 1)
        const target = new URL(opened[0].args[0])
        assert.equal(target.host, 'github.com')
        assert.equal(target.searchParams.get('q'), 'Electron 桌面应用')
        await run(() => window.byocursor.runTask('打开下载文件夹', null))
        await run(() => window.byocursor.runTask('在 B 站搜索 Vue3 教程', null))
        const failed = await run(() => window.byocursor.runTask('启动 Edge', null))
        assert.match(failed.error, /未在常用安装目录找到/)
        assert.equal(opened.length, 3)
        assert.equal(opened[1], app.getPath('downloads'))
        assert.equal(new URL(opened[2]).searchParams.get('keyword'), 'Vue3 教程')
        const task = (text) => run((value) => window.byocursor.runTask(value, null), text)
        for (const [root, label] of Object.entries({
          desktop: '桌面',
          documents: '文档',
          pictures: '图片',
          music: '音乐',
          videos: '视频',
        })) {
          assert.ok((await task(`打开${label}文件夹`)).message)
          assert.equal(opened.at(-1), app.getPath(root))
        }
        // A redirected test desktop with one real folder, a file and a missing entry.
        const desktop = await fs.mkdtemp(join(dir, 'desktop-'))
        const project = join(desktop, '测试项目')
        await fs.mkdir(project)
        await fs.writeFile(join(desktop, '示例.txt'), 'fixture')
        app.getPath = (name) => (name === 'desktop' ? desktop : originals[4].call(app, name))
        assert.ok((await task('打开桌面上的测试项目文件夹')).message)
        assert.equal(opened.at(-1), project)
        const before = opened.length
        assert.match((await task('打开桌面上的示例.txt文件夹')).error, /不会启动文件/)
        assert.match((await task('打开桌面上的缺失文件夹')).error, /未找到/)
        assert.equal(opened.length, before)
        console.log(
          'PASS system folders, redirected desktop, child directory and non-directory rejection',
        )
        assert.equal(calls.length, 0)
        console.log(
          'PASS unified input, Chrome arguments, default browser, downloads, missing app and zero model calls',
        )
      } finally {
        ;[shell.openExternal, shell.openPath, cp.spawn, fs.stat, app.getPath] = originals
      }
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
        const task = document.querySelector('textarea[aria-label="任务描述"]')
        task.value = '看看当前画面'
        task.dispatchEvent(new Event('input'))
        await Promise.resolve()
        document.querySelector('button.control').click()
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
      // A colloquial request goes through the text model, then the same folder executor.
      const { dialog } = require('electron')
      const originalDialog = dialog.showMessageBox
      const originalPath = shell.openPath
      const destinations = []
      const prompts = []
      try {
        shell.openPath = async (path) => {
          destinations.push(path)
          return ''
        }
        dialog.showMessageBox = async (_, options) => {
          prompts.push(options.detail)
          return { response: prompts.length === 1 ? 0 : 1 }
        }
        const askFolder = () =>
          run(
            (shown) => window.byocursor.runTask('能把我放桌面图标的地方调出来吗？', shown),
            messages,
          )
        modelReply = JSON.stringify({ action: 'folder', root: 'desktop' })
        assert.match((await askFolder()).error, /已取消/)
        assert.equal(destinations.length, 0)
        replies.push(modelReply, JSON.stringify({ action: 'finish' }))
        assert.match((await askFolder()).message, /桌面文件夹/)
        modelReply = JSON.stringify({ action: 'folder', root: 'desktop', child: '未提到的目录' })
        assert.match((await askFolder()).error, /未返回受支持的动作/)
        assert.deepEqual(prompts, ['桌面文件夹', '桌面文件夹'])
        assert.deepEqual(destinations, [app.getPath('desktop')])
        assert.equal(calls.length, 9)
        console.log('PASS model folder selection, cancellation and invented name rejection')
      } finally {
        dialog.showMessageBox = originalDialog
        shell.openPath = originalPath
      }
      // Use real .lnk parsing in an isolated menu. Never run an actual executable.
      const originalSpawn = cp.spawn
      const getPath = app.getPath
      const originalData = process.env.ProgramData
      const originalPrograms = process.env.ProgramFiles
      try {
        const menu = join(dir, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
        const file = join(dir, 'Tree.exe')
        await fs.mkdir(menu, { recursive: true })
        await fs.writeFile(file, 'not a program')
        assert.ok(shell.writeShortcutLink(join(menu, 'Tree Notes.lnk'), 'create', { target: file }))
        process.env.ProgramData = dir
        process.env.ProgramFiles = dir
        app.getPath = (name) => (name === 'appData' ? join(dir, 'user') : getPath.call(app, name))
        const started = []
        cp.spawn = (file, args, options) => {
          started.push({ file, args, shell: options.shell })
          const child = new EventEmitter()
          child.unref = () => {}
          queueMicrotask(() => child.emit('spawn'))
          return child
        }
        dialog.showMessageBox = async (_, options) => {
          assert.ok(options.detail.includes(file))
          return { response: 1 }
        }
        const task = (text) =>
          run((goal, shown) => window.byocursor.runTask(goal, shown), text, messages)
        assert.match((await task('打开 Tree Notes')).message, /Tree Notes/)
        assert.equal(calls.length, 9)
        replies.push(
          ...[
            { action: 'find_apps', query: 'Tree' },
            { action: 'open_app', id: 1 },
            { action: 'finish' },
          ].map((item) => JSON.stringify(item)),
        )
        assert.match((await task('能把 Tree 调出来吗？')).message, /Tree Notes/)
        assert.equal(calls.length, 12)
        assert.deepEqual(started, Array(2).fill({ file, args: [], shell: false }))
        assert.match(bodies.at(-2), /"name":"Tree Notes"/)
        assert.match(bodies.at(-1), /已发出打开请求/)
        assert.ok(!bodies.slice(-3).join('').includes('byocursor-smoke-'))
        console.log(
          'PASS isolated Start Menu, local launch and three-turn text model with no path disclosure',
        )
      } finally {
        process.env.ProgramData = originalData
        process.env.ProgramFiles = originalPrograms
        app.getPath = getPath
        cp.spawn = originalSpawn
        dialog.showMessageBox = originalDialog
      }
      finish(0)
    } catch (error) {
      console.error('FAIL desktop check:', error.message)
      finish(1)
    }
  })
})
server.listen(0, '127.0.0.1', () => require('../out/main/index.js'))
