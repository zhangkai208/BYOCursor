import { findApps, recheckApp, type MenuApp, type MenuSource } from './startMenu'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { stat, lstat, realpath } from 'node:fs/promises'
import { folderLabel, type FolderCommand } from '../shared/folder'
import { join, relative } from 'node:path'
import {
  address,
  applications,
  destinations,
  type Command,
  type CommandResult,
} from '../shared/command'

type Program = keyof typeof applications
const installations: Record<Program, string[]> = {
  chrome: ['Google/Chrome/Application/chrome.exe'],
  edge: ['Microsoft/Edge/Application/msedge.exe'],
  wechat: ['Tencent/Weixin/Weixin.exe', 'Tencent/WeChat/WeChat.exe'],
}
// Never resolve a path via PATH, a shell, user text, or the model response.
async function installed(program: Program) {
  const roots = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA,
  ]
  for (const relative of installations[program])
    for (const root of roots) {
      if (!root) continue
      const path = join(root, relative)
      if (
        await stat(path).then(
          (info) => info.isFile(),
          () => false,
        )
      )
        return path
    }
}
function launch(file: string, url?: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(file, url ? [url] : [], { shell: false, stdio: 'ignore', detached: true })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
function menuSource(): MenuSource {
  const local = process.env.LOCALAPPDATA
  const paths = (values: (string | undefined)[]) => values.filter((path): path is string => !!path)
  return {
    menus: paths([app.getPath('appData'), process.env.ProgramData]).map((root) =>
      join(root, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    ),
    installs: paths([
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      local && join(local, 'Programs'),
    ]),
    readLink: (path) => shell.readShortcutLink(path),
  }
}
export function searchMenu(query: string, signal: AbortSignal) {
  return findApps(menuSource(), query, signal)
}
export async function openMenuApp(
  win: BrowserWindow,
  items: MenuApp[],
  signal: AbortSignal,
): Promise<CommandResult> {
  if (!items.length)
    return {
      error:
        '开始菜单中没有找到可直接启动的应用，请核对名称。仅支持常用安装目录下的无参数快捷方式。',
    }
  signal.throwIfAborted()
  const { response } = await dialog.showMessageBox(win, {
    title: 'BYOCursor · 开始菜单',
    type: 'question',
    message: items.length === 1 ? '确认打开这个应用？' : '请选择要打开的应用',
    detail: items.map(({ name, file }, i) => i + 1 + ' · ' + name + '\n' + file).join('\n\n'),
    buttons: ['取消', ...items.map((_, i) => (items.length === 1 ? '打开' : '打开 ' + (i + 1)))],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  })
  const item = items[response - 1]
  if (!item) return { error: '已取消，未打开。' }
  signal.throwIfAborted()
  if (!(await recheckApp(menuSource(), item)))
    return { error: '应用快捷方式或目标已变化，未启动。' }
  signal.throwIfAborted()
  try {
    await launch(item.file)
    return { message: '已请求打开 ' + item.name }
  } catch {
    return { error: '未能启动应用，请检查安装状态。' }
  }
}
async function openFolder(cmd: FolderCommand, signal: AbortSignal): Promise<CommandResult> {
  const label = folderLabel(cmd)
  try {
    const base = app.getPath(cmd.root)
    const path = cmd.child ? join(base, cmd.child) : base
    // openPath can also launch files. Accept only directories, never child links or junctions.
    if (cmd.child) {
      const entry = await lstat(path)
      if (
        !entry.isDirectory() ||
        entry.isSymbolicLink() ||
        relative(await realpath(base), await realpath(path)).toLowerCase() !==
          cmd.child.toLowerCase()
      )
        return { error: '只能打开指定位置的直属文件夹，不会启动文件或跟随目录链接。' }
    } else if (!(await stat(base)).isDirectory()) return { error: `${label}不可用。` }
    signal.throwIfAborted()
    if (!(await shell.openPath(path))) return { message: `已请求打开 ${label}` }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { error: `未找到 ${label}。请核对位置和名称。` }
  }
  return { error: `无法打开 ${label}，请检查目录和访问权限。` }
}
export async function executeCommand(
  win: BrowserWindow,
  cmd: Command,
  fromModel: boolean,
  signal: AbortSignal,
): Promise<CommandResult> {
  if (cmd.action === 'lookup') return openMenuApp(win, await searchMenu(cmd.query, signal), signal)
  if (cmd.action === 'observe' || cmd.action === 'control') return { window: cmd.action }
  if (
    cmd.action !== 'open' &&
    cmd.action !== 'web' &&
    cmd.action !== 'url' &&
    cmd.action !== 'folder'
  )
    return {
      error: '未识别可执行的安全动作。请换个说法，例如「打开微信」或「在 GitHub 搜索 Electron」。',
    }
  const url = cmd.action === 'web' || cmd.action === 'url' ? address(cmd) : undefined
  const program =
    cmd.action === 'open' ? cmd.app : cmd.action === 'folder' ? undefined : cmd.browser
  const name =
    cmd.action === 'folder'
      ? folderLabel(cmd)
      : program && program !== 'default'
        ? applications[program]
        : '默认浏览器'
  const detail =
    cmd.action === 'web'
      ? `${destinations[cmd.site].name}${cmd.query ? ' · 搜索「' + cmd.query + '」' : ''}`
      : cmd.action === 'url'
        ? cmd.url
        : ''
  const summary = detail ? `${name} → ${detail}` : name
  signal.throwIfAborted()
  if (fromModel || cmd.action === 'url') {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: 'BYOCursor · 确认目标',
      message: fromModel ? '按 AI 理解的目标打开？' : '打开这个 HTTPS 地址？',
      detail: summary,
      buttons: ['取消', '打开'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (response !== 1) return { error: '已取消，未打开。' }
  }
  signal.throwIfAborted()
  try {
    if (cmd.action === 'folder') return openFolder(cmd, signal)
    if (program === 'default' && url) {
      await shell.openExternal(url)
    } else if (program && program !== 'default') {
      const file = await installed(program)
      if (!file)
        return {
          error: `未在常用安装目录找到 ${name}。${url ? '试试不指定浏览器。' : '请先检查是否安装。'}`,
        }
      signal.throwIfAborted()
      await launch(file, url)
    } else return { error: '缺少网页地址。' }
    return { message: `已请求打开 ${summary}` }
  } catch {
    return { error: `未能打开 ${name}，请检查系统设置。` }
  }
}
