import { test } from 'node:test'
import assert from 'node:assert/strict'
import { address, localCommand, parseIntent } from '../src/shared/command.ts'

test('明确的中文任务直接生成指定浏览器和站点的动作', () => {
  for (const text of [
    '帮我用 Chrome 打开 GitHub 搜索 Electron 桌面应用相关的开源项目',
    '用谷歌浏览器在 GitHub 上搜一下 Electron 桌面应用',
  ]) {
    const value = localCommand(text)
    assert.deepEqual(value, {
      action: 'web',
      site: 'github',
      query: 'Electron 桌面应用',
      browser: 'chrome',
    })
    const url = new URL(address(value))
    assert.equal(url.host, 'github.com')
    assert.equal(url.searchParams.get('q'), value.query)
    assert.equal(url.searchParams.get('type'), 'repositories')
  }
  assert.equal(address(localCommand('打开 GitHub')), 'https://github.com/')
  assert.equal(localCommand('打开微信').app, 'wechat')
  assert.equal(localCommand('请帮我打开下载文件夹').app, 'downloads')
  assert.equal(localCommand('启动 Chrome').app, 'chrome')
  assert.equal(localCommand('打开 Chrome 浏览器').app, 'chrome')
  assert.equal(localCommand('打开谷歌浏览器并访问 github.com').url, 'https://github.com/')
  assert.equal(localCommand('查找下载按钮'), undefined)
  assert.equal(
    localCommand('用 Edge 打开 https://example.org/hello').url,
    'https://example.org/hello',
  )
  assert.equal(localCommand('帮我看看这个报错').action, 'observe')
  assert.equal(localCommand('点击下一页').action, 'control')
  assert.equal(localCommand('去代码托管平台找几款开源桌面工具'), undefined)
})
test('站点搜索只编码一个查询参数，拒绝无效 URL、空查询与过长内容', () => {
  const query = 'C++ & q=hello #1'
  const result = localCommand('在 B 站搜索 ' + query)
  const url = new URL(address(result))
  assert.equal(url.host, 'search.bilibili.com')
  assert.deepEqual([...url.searchParams], [['keyword', query]])
  for (const text of [
    '搜索',
    '搜索一下',
    '搜索 ' + 'a'.repeat(301),
    '打开 file:///C:/test',
    '打开 javascript:abc',
    '打开 https://user:secret@example.org',
    '打开 https://example.org\\@other.org',
    '打开 C:\\temp\\abc.exe',
  ])
    assert.equal(localCommand(text)?.action, 'unknown', text)
})
test('模型只可选择白名单动作，不接受命令行、URL、越权字段和批量动作', () => {
  const web = { action: 'web', browser: 'edge', site: 'github', query: 'node' }
  assert.deepEqual(parseIntent('```json\n' + JSON.stringify(web) + '\n```'), web)
  assert.deepEqual(parseIntent('{"action":"open","app":"wechat"}'), {
    action: 'open',
    app: 'wechat',
  })
  for (const item of [
    [web],
    null,
    { ...web, site: 'constructor' },
    { ...web, query: '\r\n' },
    { ...web, browser: '--foo' },
    { ...web, extra: 1 },
    { action: 'url', url: 'https://example.org' },
    { action: 'open', app: 'cmd' },
    { action: 'open', app: '__proto__' },
    { action: 'control', id: 1 },
  ])
    assert.equal(parseIntent(JSON.stringify(item)), undefined)
})
