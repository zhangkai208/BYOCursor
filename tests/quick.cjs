// Isolated profile, no real browser launches, no system key injection or desktop capture.
const { app, globalShortcut, desktopCapturer, shell } = require('electron')
const assert = require('node:assert/strict')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const dir = mkdtempSync(join(tmpdir(), 'byocursor-quick-'))
app.setPath('userData', dir)
app.setPath('sessionData', dir)
delete process.env.ELECTRON_RENDERER_URL
let launch
const register = globalShortcut.register.bind(globalShortcut)
globalShortcut.register = (key, callback) => {
  assert.equal(key, 'Ctrl+Alt+Space')
  launch = callback
  const success = register(key, callback)
  console.log(
    success
      ? 'PASS global shortcut registered'
      : 'INFO shortcut already occupied, testing callback and fallback',
  )
  return success
}
const opened = []
shell.openExternal = async (url) => {
  opened.push(url)
}
shell.openPath = async (path) => {
  opened.push(path)
  return ''
}
const wins = []
let loaded = 0
const wait = async (check, label) => {
  for (let i = 0; i < 120; i++) {
    if (await check()) return
    await delay(25)
  }
  throw Error('Timed out: ' + label)
}
async function check(main, quick) {
  const run = (win, fn, ...args) =>
    win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`)
  const visible = () => quick.isVisible()
  const focus = async () =>
    visible() &&
    (await run(
      quick,
      () =>
        document.activeElement === document.querySelector('input') &&
        !document.querySelector('input').value,
    ))
  const show = async () => {
    launch()
    await wait(focus, 'quick focus')
  }
  const type = (text) =>
    run(
      quick,
      (value) => {
        const box = document.querySelector('input')
        box.value = value
        box.dispatchEvent(new Event('input'))
      },
      text,
    )
  const key = (key, extra = {}) =>
    run(
      quick,
      (key, extra) =>
        document
          .querySelector('input')
          .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...extra })),
      key,
      extra,
    )
  await wait(() => main.isVisible(), 'main visible')
  assert.equal(await run(main, () => typeof window.quick), 'undefined')
  assert.equal(await run(quick, () => typeof window.byocursor), 'undefined')
  assert.equal(await run(quick, () => typeof window.quick.runTask), 'function')
  assert.match(await run(main, () => window.byocursor.shortcut()), /Ctrl\+Alt\+Space|占用/)
  main.close()
  await wait(() => !main.isVisible(), 'close to tray')
  assert.ok(!main.isDestroyed())
  await show()
  assert.ok(!main.isVisible())
  const query = '帮我用浏览器搜索今天鹰潭的天气'
  await type(query)
  await key('Enter', { isComposing: true })
  await key('Enter', { repeat: true })
  assert.equal(opened.length, 0)
  assert.match(
    await run(quick, () => document.querySelector('[role=status]').textContent),
    /不调用模型/,
  )
  await key('Enter')
  await wait(() => !visible(), 'auto hide')
  assert.equal(opened.length, 1)
  assert.equal(new URL(opened[0]).searchParams.get('q'), '今天鹰潭的天气')
  assert.equal(await run(main, () => document.querySelector('.drafts button').title), query)
  console.log(
    'PASS close to tray, focused quick box, IME, local search, auto-hide and shared history',
  )
  await show()
  await type('打开 file:///C:/test')
  await key('Enter')
  await wait(() => run(quick, () => !!document.querySelector('.problem')), 'error stays visible')
  assert.ok(visible())
  await type('打开桌面文件夹')
  await key('Enter')
  await wait(() => !visible(), 'retry')
  assert.equal(opened[1], app.getPath('desktop'))
  await show()
  const value = () => run(quick, () => document.querySelector('input').value)
  await type('搜索 不执行')
  await key('ArrowUp', { isComposing: true })
  assert.equal(await value(), '搜索 不执行')
  await key('ArrowUp')
  assert.equal(await value(), '打开桌面文件夹')
  await key('ArrowUp')
  assert.equal(await value(), query)
  await key('ArrowDown')
  await key('ArrowDown')
  assert.equal(await value(), '搜索 不执行')
  await key('Escape')
  await wait(() => !visible(), 'Esc')
  assert.equal(opened.length, 2)
  await show()
  await type('能把我放桌面图标的地方调出来吗？')
  await wait(
    () =>
      run(
        quick,
        () =>
          document.querySelector('.primary')?.textContent.includes('配置模型') &&
          !document.querySelector('.primary').disabled,
      ),
    'configuration prompt',
  )
  await key('Enter')
  await wait(
    () =>
      main.isVisible() &&
      !visible() &&
      run(main, () => !!document.querySelector('#model-title').closest('dialog').open),
    'settings handoff',
  )
  assert.match(await run(main, () => document.querySelector('textarea').value), /桌面图标/)
  console.log('PASS errors and retry, Esc, fresh input and settings handoff')
  launch()
  await delay(75)
  assert.ok(!visible())
  await run(main, () => document.querySelector('#model-title').closest('dialog').close())
  await delay(75)
  await run(main, () => document.querySelector('.section button').click())
  await wait(
    () => run(main, () => !document.querySelector('.drafts button')),
    'clear shared history',
  )
  await show()
  await key('ArrowUp')
  assert.equal(await value(), '')
  await key('Escape')
  await wait(() => !visible(), 'hidden after history test')
  console.log('PASS arrow recall without execution, draft restoration and clear shared history')
  // Stop a pending model request; even the synthetic URL must never be contacted.
  const saved = await run(main, () =>
    window.byocursor.saveProfile({
      model: 'fixture',
      baseUrl: 'http://127.0.0.1:9777/v1',
      apiKey: '',
      keepKey: false,
    }),
  )
  assert.ok(saved.profile)
  let called = false,
    aborted = false
  const originalFetch = global.fetch
  global.fetch = async (_, options) =>
    new Promise((_, reject) => {
      called = true
      options.signal.addEventListener(
        'abort',
        () => {
          aborted = true
          reject(options.signal.reason)
        },
        { once: true },
      )
    })
  await show()
  await type('请问哪里能找到我的图片文件夹？')
  await wait(
    () => run(quick, () => document.querySelector('.primary')?.textContent.includes('发送指令')),
    'show network disclosure',
  )
  await key('Enter')
  await wait(() => called, 'start mock model request')
  await key('Escape')
  await wait(() => aborted && !visible(), 'cancel pending request')
  global.fetch = originalFetch
  console.log('PASS Esc cancels an active model request without executing another action')
  desktopCapturer.getSources = async () => [
    { id: quick.getMediaSourceId(), name: 'test own' },
    { id: 'window:123:0', name: 'test other' },
  ]
  await run(main, () => window.byocursor.launch())
  await wait(focus, 'header launch')
  await type('看看这个报错')
  await key('Enter')
  await wait(() => run(main, () => !!document.querySelector('.windows button')), 'window handoff')
  assert.equal(await run(main, () => document.querySelectorAll('.windows button').length), 1)
  assert.equal(opened.length, 2)
  assert.ok(!visible())
  console.log('PASS modal protection, header launch, screen handoff and own-window filtering')
  app.quit()
}
setTimeout(() => {
  console.error('Quick check timed out')
  app.exit(1)
}, 22000)
app.on('browser-window-created', (_, win) => {
  wins.push(win)
  win.webContents.once('did-finish-load', () => {
    if (++loaded === 2) start()
  })
})
let started = false
function start() {
  if (started) return
  started = true
  check(...wins).catch((error) => {
    console.error(error)
    app.exit(1)
  })
}
require('../out/main/index.js')
