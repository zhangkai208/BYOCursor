import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { ButtonTarget, Observation, AgentError, Plan } from '../shared/agent'
import { endpoints, wireOptions } from '../shared/protocol'
import { permitted, agentPrompt, parseDecision } from './decision'
import { chat, connection, messageFor } from './provider'
import type { StoredProfile } from './profile'

type Source = { id: string; name: string }
type Snapshot = {
  owner: string
  image: string
  buttons: (Omit<ButtonTarget, 'id'> & { key: string })[]
}
type Session = {
  source: Source
  owner: string
  frame: Observation
  keys: string[]
  goal?: string
  pending?: { ticket: string; target: ButtonTarget; expires: number }
}
class WindowError extends Error {}

// Native handles and control keys never cross the preload bridge. Non-empty key = invoke once.
function native(source: Source, signal: AbortSignal, owner = '', key = ''): Promise<string> {
  const handle = /^window:(\d+):0$/.exec(source.id)?.[1]
  if (!handle) throw new WindowError('窗口标识无效，请重新选择。')
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile(
      join(__dirname, '../controller/WindowAction.exe'),
      [handle, String(process.pid)],
      { windowsHide: true, timeout: 8000, signal, maxBuffer: 5 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => {
        if (!err) return resolve(stdout)
        const message =
          err.code === 11
            ? '选中窗口无法提供清晰画面，请恢复窗口或改用截图问答。'
            : err.code === 12
              ? '按钮或画面已变化，已阻止本次点击。'
              : err.code === 'ENOENT'
                ? '找不到 Windows 控制器，请重新构建。'
                : '无法确认窗口状态。请检查目标应用，不会自动重试。'
        reject(new WindowError(message))
      },
    )
    child.stdin?.on('error', () => child.kill())
    child.stdin?.end([Buffer.from(source.name).toString('base64'), owner, key, ''].join('\n'))
  })
}

async function observe(
  source: Source,
  signal: AbortSignal,
  owner = '',
  history: string[] = [],
): Promise<Session> {
  const raw: Snapshot = JSON.parse(await native(source, signal, owner))
  signal.throwIfAborted()
  const keys: string[] = []
  const buttons: ButtonTarget[] = []
  for (const { label, key, x, y, width, height } of raw.buttons) {
    if (!permitted(label)) continue
    keys.push(key)
    buttons.push({ id: keys.length, label, x, y, width, height })
  }
  return {
    source,
    owner: raw.owner,
    keys,
    frame: { title: source.name, image: raw.image, buttons, history },
  }
}

export function bindAgent(
  win: BrowserWindow,
  authorize: (event: IpcMainInvokeEvent) => void,
  select: (ticket: string) => Promise<Source | undefined>,
  read: () => Promise<StoredProfile | null>,
  decrypt: (value: string) => Promise<string>,
) {
  let session: Session | undefined
  let active: AbortController | undefined
  function stop() {
    session = undefined
    active?.abort()
  }
  win.once('closed', stop)
  win.webContents.on('did-start-navigation', stop)
  win.webContents.on('render-process-gone', stop)
  ipcMain.handle('agent:stop', (event) => {
    authorize(event)
    stop()
  })
  async function run<T>(
    event: IpcMainInvokeEvent,
    job: (signal: AbortSignal) => Promise<T | AgentError>,
  ): Promise<T | AgentError> {
    authorize(event)
    if (active) return { error: '请等待当前步骤结束。' }
    active = new AbortController()
    const signal = AbortSignal.any([active.signal, AbortSignal.timeout(100000)])
    try {
      const result = await job(signal)
      signal.throwIfAborted()
      return result
    } catch (error) {
      session = undefined
      return {
        error: signal.aborted
          ? '任务已停止或超时。请检查目标窗口。'
          : error instanceof WindowError
            ? error.message
            : messageFor(error),
        ended: true,
      }
    } finally {
      active = undefined
    }
  }
  ipcMain.handle('agent:start', (event, ticket: string) =>
    run<Observation>(event, async (signal) => {
      session = undefined
      const source = await select(ticket)
      if (!source) return { error: '窗口已变化，请刷新后重新选择。' }
      session = await observe(source, signal)
      return session.frame
    }),
  )
  ipcMain.handle('agent:plan', (event, goal: string) =>
    run<Plan>(event, async (signal) => {
      const task = session
      if (
        !task ||
        typeof goal !== 'string' ||
        !goal.trim() ||
        goal.length > 3000 ||
        (task.goal && task.goal !== goal)
      )
        return { error: '任务已失效，请重新选择窗口。', ended: true }
      task.pending = undefined
      const saved = await read()
      if (!saved) return { error: '请先保存视觉模型设置。' }
      signal.throwIfAborted()
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'BYOCursor · 确认发送',
        message: '把这一步的画面交给模型判断？',
        detail: `服务：${endpoints(saved.baseUrl, saved).generate}\n模型：${saved.model}\n\n仅发送当前截图、任务、候选按钮名称与位置、已点击的按钮名称和操作规则。请检查隐私，服务可能计费。不会自动点击。`,
        buttons: ['取消', '发送这一步'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (response !== 1) return { error: '已取消，未发送。' }
      signal.throwIfAborted()
      const config = await connection(
        {
          ...wireOptions(saved),
          baseUrl: saved.baseUrl,
          model: saved.model,
          apiKey: '',
          keepKey: true,
        },
        saved,
        decrypt,
      )
      const text = await chat(config, signal, {
        prompt: agentPrompt(goal, task.frame),
        image: task.frame.image,
      })
      signal.throwIfAborted()
      const decision = parseDecision(text, task.frame)
      if (!decision)
        return { error: '模型没有返回允许的单步动作，未执行。请检查模型是否支持图片和 JSON。' }
      const ticket = crypto.randomUUID()
      if (decision.action === 'click') {
        task.goal = goal
        task.pending = {
          ticket,
          target: task.frame.buttons[decision.id - 1],
          expires: Date.now() + 60000,
        }
      } else session = undefined
      return { decision, ticket }
    }),
  )
  ipcMain.handle('agent:apply', (event, ticket: string) =>
    run<Observation>(event, async (signal) => {
      const task = session
      const pending = task?.pending
      if (!task || !pending || pending.ticket !== ticket || pending.expires <= Date.now())
        return { error: '点击建议已失效，请重新选择窗口。', ended: true }
      task.pending = undefined
      const { target, expires } = pending
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'BYOCursor · 单次点击',
        message: `只点击一次「${target.label}」？`,
        detail: `窗口：${task.frame.title}\n\n请核对高亮区域和目标应用。按钮可能产生不可撤销的操作。如涉及隐私、发送、删除或支付，请取消。执行后仅在本地重新截图。`,
        buttons: ['取消', '确认点击一次'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (response !== 1) return { error: '已取消，未点击。' }
      if (Date.now() >= expires) return { error: '确认超时，未点击。请重新选择窗口。', ended: true }
      signal.throwIfAborted()
      session = undefined
      try {
        await native(task.source, signal, task.owner, task.keys[target.id - 1])
        await delay(650, undefined, { signal })
        const next = await observe(task.source, signal, task.owner, [
          ...task.frame.history,
          target.label,
        ])
        session = { ...next, goal: task.goal }
        return next.frame
      } catch (error) {
        return {
          error: `${error instanceof WindowError ? error.message : '未取得新画面。'} 请核对实际结果，任务已停止。`,
          ended: true,
        }
      }
    }),
  )
}
