import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runTaskLoop } from '../src/main/taskLoop.ts'
const app = { name: '小树 Pro', file: 'PRIVATE-file', link: 'PRIVATE-link' }
const find = { action: 'find_apps', query: '小树' }
const open = { action: 'open_app', id: 1 }
const folder = { action: 'folder', root: 'desktop' }
const finish = { action: 'finish' }
async function run(replies, replace = {}, signal = new AbortController().signal) {
  const prompts = [],
    actions = [],
    progress = []
  const tools = {
    decide: async (prompt) => {
      prompts.push(prompt)
      assert.ok(replies.length)
      return JSON.stringify(replies.shift())
    },
    find: async (query) => {
      actions.push(query)
      return [app]
    },
    open: async (apps) => {
      actions.push(apps)
      return { message: '已请求打开 小树 Pro' }
    },
    execute: async (command) => {
      actions.push(command)
      return { message: '已请求打开 桌面' }
    },
    progress: (value) => progress.push(value),
    ...replace,
  }
  const result = await runTaskLoop('能调出小树笔记和桌面吗？', tools, signal)
  return { prompts, actions, progress, ...result }
}
test('多轮使用真实候选及工具回执，不向模型回传路径', async () => {
  const r = await run([find, open, folder, finish])
  assert.deepEqual(r.actions, ['小树', [app], folder])
  assert.equal(r.message, '已请求打开 小树 Pro；已请求打开 桌面')
  assert.equal(r.prompts.length, 4)
  assert.match(r.prompts[1], /"id":1,"name":"小树 Pro"/)
  assert.match(r.prompts[2], /已发出打开请求/)
  assert.ok(!r.prompts.join('').includes('PRIVATE'))
  assert.ok(r.progress.some((value) => value.includes('开始菜单')))
})
test('同名候选交给本地用户选择；重新查询使旧编号失效', async () => {
  const duplicate = { ...app, file: 'PRIVATE-other' }
  const r = await run([find, open, finish], { find: async () => [app, duplicate] })
  assert.deepEqual(r.actions, [[app, duplicate]])
  const stale = await run([find, { ...find, query: '小树笔记' }, open])
  assert.match(stale.error, /过期/)
  assert.equal(stale.actions.length, 2)
})
test('可根据空结果改用原文短名称；拒绝虚构查询、额外字段及无效编号', async () => {
  const r = await run([{ ...find, query: '小树笔记' }, find, open, finish], {
    find: async (q) => (q === '小树' ? [app] : []),
  })
  assert.match(r.prompts[1], /"results":\[\]/)
  assert.match(r.message, /小树 Pro/)
  for (const call of [
    open,
    { ...open, id: '1' },
    { ...find, query: '虚构应用' },
    { ...find, args: '--help' },
    { ...open, path: 'cmd.exe' },
    finish,
  ]) {
    const r = await run([call])
    assert.ok(r.error)
    assert.deepEqual(r.actions, [])
  }
})
test('取消、重复动作、两次打开和五轮预算均停止；保留已发出的回执', async () => {
  assert.match((await run([find, find])).error, /重复/)
  assert.match((await run([folder, folder])).error, /已请求打开 桌面.*重复/)
  assert.match((await run([find, open, folder, find])).error, /次数上限/)
  const r = await run([find, { ...find, query: '小树笔记' }, { ...open, id: 2 }, folder, finish])
  assert.equal(r.prompts.length, 5)
  assert.ok(r.message)
  const abort = new AbortController()
  await assert.rejects(
    run(
      [find],
      {
        find: async () => {
          abort.abort()
          return [app]
        },
      },
      abort.signal,
    ),
    { name: 'AbortError' },
  )
  assert.match(
    (await run([folder], { execute: async () => ({ error: '已取消' }) })).error,
    /已取消/,
  )
  assert.match((await run([folder, { action: 'bogus' }])).error, /已请求打开 桌面.*已停止/)
})
