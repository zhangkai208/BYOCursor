// Real Windows actions, always pinned to a new disposable gallery. Only loopback sees synthetic data.
const { app, desktopCapturer, dialog } = require('electron')
const { mkdtempSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { spawnSync } = require('node:child_process')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { createInterface } = require('node:readline')
const assert = require('node:assert/strict')
const dir = mkdtempSync(join(tmpdir(), 'byocursor-agent-'))
app.setPath('userData', dir)
app.setPath('sessionData', dir)
delete process.env.ELECTRON_RENDERER_URL
const gallery = require('./gallery.cjs')()
const lines = createInterface({ input: gallery.stdout })[Symbol.asyncIterator]()
const title = 'BYOCursor · 虚构展馆'
const goal = '帮我查一下星空展几点关门。'
const seen = []
const server = createServer(async (req, res) => {
  try {
    let body = ''
    for await (const part of req) body += part
    const content = JSON.parse(body).messages[0].content
    if (typeof content === 'string' && !content.includes('你是 Windows 操控助手')) {
      assert.ok(content.includes(goal))
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ action: 'control' }) } }],
        }),
      )
      return
    }
    const visual = Array.isArray(content)
    const prompt = visual ? content[0].text : content
    const image = visual ? content[1].image_url.url : null
    assert.ok(prompt.includes(goal))
    if (visual) assert.match(image, /^data:image\/jpeg;base64,\/9j\//)
    else {
      assert.match(prompt, /看不到画面/)
      assert.ok(!prompt.includes('base64'))
    }
    assert.equal(prompt.includes('key"'), false)
    const fields = JSON.parse(prompt.slice(prompt.lastIndexOf('：') + 1))
    const next =
      fields.find((b) => b.label === '星空展') || fields.find((b) => b.label === '开放时间')
    seen.push({ image, prompt })
    const reply = next
      ? { action: 'click', id: next.id, reason: '查看' + next.label }
      : { action: 'done', reason: '19:00 关门' }
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }))
  } catch (error) {
    console.error(error.message)
    res.writeHead(400).end()
  }
})
function finish(code) {
  gallery.kill()
  server.closeAllConnections()
  server.close()
  app.exit(code)
}
setTimeout(() => {
  console.error('Agent test timed out')
  finish(1)
}, 45000)
// Reuse the first button's key after the real window has changed. The helper must refuse it.
function probe(handle, owner = '', key = '', mode = 'visual', state = '') {
  const exe = join(__dirname, '..', 'out', 'controller', 'WindowAction.exe')
  return spawnSync(exe, [handle, String(process.pid), mode], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 5000,
    input: [Buffer.from(title).toString('base64'), owner, key, state, ''].join('\n'),
  })
}
async function check(win, handle) {
  await once(win.webContents, 'did-finish-load')
  const run = (fn, ...args) =>
    win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`)
  const click = (selector) =>
    run(async (s) => {
      for (let i = 0; i < 250; i++) {
        const button = document.querySelector(s)
        if (button && !button.disabled) {
          if (s === '.agent-panel .execute' && document.querySelector('.picture img')) {
            const img = document.querySelector('.picture img')
            await img.decode()
            const rect = img.getBoundingClientRect()
            const target = document.querySelector('.picture i').getBoundingClientRect()
            const offset = (target.left - rect.left) / rect.width
            const expected = document
              .querySelector('.agent-panel section b')
              .textContent.includes('星空展')
              ? 0.53
              : 0.07
            if (Math.abs(offset - expected) > 0.06 || target.width < rect.width * 0.25)
              throw Error('Misaligned highlight')
          }
          button.click()
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 35))
      }
      throw Error('Missing ' + s + ' ' + document.querySelector('.agent-panel')?.textContent)
    }, selector)
  const config = {
    model: 'mock',
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    apiKey: '',
    keepKey: false,
  }
  assert.ok((await run((c) => window.byocursor.saveProfile(c), config)).profile)
  const ready = once(win.webContents, 'did-finish-load')
  win.reload()
  await ready
  const answers = [0, 1, 0, 1, 1, 1, 1, 1]
  const confirmations = []
  dialog.showMessageBox = async (_, options) => {
    assert.equal(options.defaultId, 0)
    assert.equal(options.cancelId, 0)
    confirmations.push(options.message)
    return { response: answers.shift() ?? 0 }
  }
  const rejected = await run(() => window.byocursor.startAgent('window:123:0'))
  assert.ok(rejected.error)
  await run((value) => {
    const input = document.querySelector('textarea[aria-label="任务描述"]')
    input.value = value
    input.dispatchEvent(new Event('input'))
  }, goal)
  const snapshot = JSON.parse(probe(handle).stdout)
  const controls = JSON.parse(probe(handle, '', '', 'ui').stdout)
  assert.equal(controls.image, null)
  const oldControl = controls.buttons.find((b) => b.label === '星空展')
  assert.ok(oldControl)
  assert.ok(controls.state)
  assert.equal(probe(handle, controls.owner, oldControl.key, 'ui', 'changed').status, 12)
  const original = snapshot.buttons.find((b) => b.label === '星空展')
  assert.ok(original)
  assert.equal(probe(handle, 'unrelated-owner', original.key).status, 10)
  await click('.control')
  await click('.windows button')
  await click('.agent-panel .plan') // Cancel the first text request.
  await click('.agent-panel .plan')
  await click('.agent-panel .execute') // Decline the first click, then request a new decision.
  await click('.agent-panel .plan')
  await click('.agent-panel .execute')
  assert.equal((await lines.next()).value, 'stars')
  assert.equal(probe(handle, snapshot.owner, original.key).status, 12)
  assert.equal(probe(handle, controls.owner, oldControl.key, 'ui', controls.state).status, 12)
  await click('.agent-panel .preview') // Explicit opt-in on the same window; no new window selection.
  await click('.agent-panel .plan')
  await click('.agent-panel .execute')
  assert.equal((await lines.next()).value, 'hours')
  await click('.agent-panel .plan')
  const final = await run(async () => {
    for (let i = 0; i < 200; i++) {
      const panel = document.querySelector('.agent-panel')
      if (panel.querySelector('section')) return panel.textContent
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return ''
  })
  assert.match(final, /AI 判断任务已完成/)
  assert.match(final, /星空展 → 开放时间/)
  assert.equal(seen.length, 4)
  assert.equal(seen[0].image, null)
  assert.equal(seen[1].image, null)
  assert.match(confirmations[0], /不发送截图/)
  assert.match(confirmations[5], /画面/)
  assert.notEqual(seen[1].image, seen[2].image)
  assert.notEqual(seen[2].image, seen[3].image)
  assert.ok(seen[3].prompt.includes('["星空展","开放时间"]'))
  assert.equal(confirmations.length, 8)
  assert.match(confirmations[4], /星空展/)
  assert.match(confirmations[6], /开放时间/)
  assert.ok((await run(() => window.byocursor.applyAgent('invalid'))).error)
  console.log(
    'PASS UIA-only first click, same-window visual handoff and second click, cancelled send/click, fresh frames, history, completion, target highlights, stale controls and invalid ticket',
  )
  finish(0)
}
async function main() {
  const handle = (await lines.next()).value
  assert.match(handle, /^\d+$/)
  desktopCapturer.getSources = async () => [{ id: `window:${handle}:0`, name: title }]
  app.once('browser-window-created', (_, win) =>
    check(win, handle).catch((error) => {
      console.error(error)
      finish(1)
    }),
  )
  server.listen(0, '127.0.0.1', () => require('../out/main/index.js'))
}
main().catch((error) => {
  console.error(error)
  finish(1)
})
