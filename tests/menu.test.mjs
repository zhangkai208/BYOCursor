import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { localCommand } from '../src/shared/command.ts'
import { findApps, recheckApp } from '../src/main/startMenu.ts'

test('未预设的软件名称本地查找，复合请求交给模型', () => {
  for (const name of ['Visual Studio Code', '小树笔记', 'Notepad++'])
    assert.deepEqual(localCommand('请帮我打开 ' + name), { action: 'lookup', query: name })
  assert.equal(localCommand('启动小树笔记然后点击新建'), undefined)
  assert.equal(localCommand('打开 demo.exe').action, 'unknown')
})

test(
  '只解析匹配的开始菜单项，精确优先、去重、拦截异常目标，启动前重查',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const base = await mkdtemp(join(tmpdir(), 'byo-menu-'))
    t.after(() => rm(base, { recursive: true, force: true }))
    const menus = ['user', 'public'].map((name) => join(base, name))
    const nested = join(menus[1], 'Studio')
    const root = join(base, 'Programs')
    for (const d of [menus[0], nested, root]) await mkdir(d, { recursive: true })
    const files = new Map()
    const add = async (menu, label, file, args = '') => {
      const path = join(menu, label + '.lnk')
      await writeFile(path, '')
      const target = join(root, file)
      await writeFile(target, '')
      files.set(path, { target, args })
    }
    await add(nested, 'Tree Notes', 'note.exe')
    await add(menus[0], 'Tree Notes', 'other.exe')
    await add(menus[0], 'Tree Notes Lite', 'lite.exe')
    await add(menus[0], 'Tree Notes Copy', 'note.exe')
    await add(menus[0], 'Tree Notes Dangerous', 'note.exe', '--anything')
    await add(menus[0], 'Tree Notes Other', '..\\other.exe')
    await add(menus[0], 'Tree Notes Admin', 'cmd.exe')
    await add(menus[0], 'Tree Notes Help', 'help.cmd')
    await add(menus[0], 'Tree Notes Installer', 'note.exe')
    await add(menus[0], 'Unrelated', 'unrelated.exe')
    const reads = []
    const source = {
      menus,
      installs: [root],
      readLink: (path) => {
        reads.push(path)
        return files.get(path)
      },
    }
    const signal = new AbortController().signal
    const result = await findApps(source, 'treenotes', signal)
    assert.deepEqual(
      result.map((x) => x.name),
      ['Tree Notes', 'Tree Notes', 'Tree Notes Lite'],
    )
    assert.ok(!reads.some((p) => /Unrelated|Installer/.test(p)))
    assert.ok(await recheckApp(source, result[0]))
    files.get(result[0].link).target = join(root, 'lite.exe')
    assert.equal(await recheckApp(source, result[0]), false)
    await assert.rejects(findApps(source, 'tree', AbortSignal.abort()), { name: 'AbortError' })
  },
)
