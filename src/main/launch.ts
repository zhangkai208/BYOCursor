import { app, dialog, shell, type BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  address,
  applications,
  destinations,
  type Command,
  type CommandResult,
} from '../shared/command'

type Program = Exclude<keyof typeof applications, 'downloads'>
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
export async function executeCommand(
  win: BrowserWindow,
  cmd: Command,
  fromModel: boolean,
  signal: AbortSignal,
): Promise<CommandResult> {
  if (cmd.action === 'observe' || cmd.action === 'control') return { window: cmd.action }
  if (cmd.action !== 'open' && cmd.action !== 'web' && cmd.action !== 'url')
    return {
      error: '未识别可执行的安全动作。请换个说法，例如「打开微信」或「在 GitHub 搜索 Electron」。',
    }
  const url = cmd.action === 'open' ? undefined : address(cmd)
  const program = cmd.action === 'open' ? cmd.app : cmd.browser
  const name = program === 'default' ? '默认浏览器' : applications[program]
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
    if (program === 'downloads') {
      const error = await shell.openPath(app.getPath('downloads'))
      if (error) return { error: '无法打开系统下载目录。' }
    } else if (program === 'default' && url) {
      await shell.openExternal(url)
    } else if (program !== 'default') {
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
