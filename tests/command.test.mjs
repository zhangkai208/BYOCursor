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
  assert.equal(localCommand('请帮我打开下载文件夹').root, 'downloads')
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

test('常用文件夹的不同说法直接解析，不需要模型或固定整句', () => {
  for (const [root, examples] of Object.entries({
    desktop: [
      '打开桌面文件夹',
      '请帮我打开一下桌面',
      '打开我的桌面目录',
      '进入 Desktop',
      '打开桌面的文件夹',
    ],
    downloads: ['打开下载文件夹', '打开下载目录', '打开下载', '进入 Downloads'],
    documents: ['前往我的文档', '打开文档文件夹'],
    pictures: ['打开图片目录'],
    music: ['进入音乐文件夹'],
    videos: ['转到视频目录'],
  })) {
    for (const text of examples)
      assert.deepEqual(localCommand(text), { action: 'folder', root }, text)
    assert.deepEqual(parseIntent(JSON.stringify({ action: 'folder', root })), {
      action: 'folder',
      root,
    })
  }
  assert.equal(localCommand('打开桌面上的微信'), undefined)
  assert.equal(localCommand('打开桌面文件夹然后删除文件'), undefined)
})
test('任意明确命名的一级子文件夹使用同一种动作，本地和模型均拒绝路径及越权字段', () => {
  const cmd = { action: 'folder', root: 'desktop', child: 'BYOCursor' }
  const goal = '打开桌面上的 BYOCursor 文件夹'
  assert.deepEqual(localCommand(goal), cmd)
  assert.deepEqual(parseIntent(JSON.stringify(cmd), goal), cmd)
  assert.deepEqual(localCommand('进入文档里的「项目 A」目录'), {
    action: 'folder',
    root: 'documents',
    child: '项目 A',
  })
  assert.deepEqual(localCommand('打开下载目录下的测试文件夹'), {
    action: 'folder',
    root: 'downloads',
    child: '测试',
  })
  for (const value of [
    { ...cmd, root: 'appData' },
    { ...cmd, root: '__proto__' },
    { ...cmd, child: '别的名字' },
    { ...cmd, path: 'D:\\' },
  ])
    assert.equal(parseIntent(JSON.stringify(value), goal), undefined)
  for (const child of [
    '..',
    '../test',
    'C:\\temp',
    'a:b',
    'a\\b',
    'a/b',
    'nul',
    'CON.txt',
    'xx.',
    'a\u202eb',
  ]) {
    const text = `打开桌面上的 ${child} 文件夹`
    assert.equal(parseIntent(JSON.stringify({ ...cmd, child }), text), undefined)
    assert.equal(localCommand(text)?.action, 'unknown', child)
  }
})
