import { localCommand, type CommandResult } from '../shared/command'
import { executeCommand, openMenuApp, searchMenu } from './launch'
import { runTaskLoop } from './taskLoop'
import { endpoints, wireOptions, sameTarget } from '../shared/protocol'
import { validQuestion } from './vision'
import { bindAgent } from './agent'
import { bindCapture } from './capture'
import { connection, listModels, chat, messageFor } from './provider'
import {
  app,
  dialog,
  ipcMain,
  safeStorage,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron'
import { join } from 'node:path'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { prepareProfile, publicProfile, type StoredProfile } from './profile'
import type {
  ProfileInput,
  ModelProfile,
  SaveResult,
  ProbeResult,
  VisionInput,
  VisionResult,
} from '../shared/types'

export function bindSettings(win: BrowserWindow) {
  const path = join(app.getPath('userData'), 'model.json')
  function authorize(event: IpcMainInvokeEvent) {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      throw Error('Unauthorized frame')
    }
  }
  const select = bindCapture(win, authorize)
  async function read(): Promise<StoredProfile | null> {
    try {
      return JSON.parse(await readFile(path, 'utf8'))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw Error('无法读取本地模型设置')
    }
  }
  async function profileInfo() {
    const profile = await read()
    return profile ? publicProfile(profile) : null
  }
  ipcMain.handle('profile:load', (event) => {
    authorize(event)
    return profileInfo()
  })
  const decrypt = async (cipher: string) =>
    (await safeStorage.decryptStringAsync(Buffer.from(cipher, 'base64'))).result
  const stopAgent = bindAgent(win, authorize, select, read, decrypt)
  let active: AbortController | null = null
  let current: BrowserWindow | undefined
  function cancel(owner: BrowserWindow) {
    if (current === owner) active?.abort()
  }
  async function run<T>(timeout: number, job: (signal: AbortSignal) => Promise<T>, owner = win) {
    if (active) return { error: '请先结束当前请求。' }
    const controller = new AbortController()
    active = controller
    current = owner
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)])
    try {
      const result = await job(signal)
      if (signal.aborted && !(result && typeof result === 'object' && 'error' in result))
        signal.throwIfAborted()
      return result
    } catch (error) {
      return { error: controller.signal.aborted ? '请求已取消。' : messageFor(error) }
    } finally {
      active = null
      current = undefined
    }
  }
  win.on('closed', () => active?.abort())
  win.webContents.on('render-process-gone', () => active?.abort())
  win.webContents.on('did-start-navigation', () => active?.abort())
  ipcMain.handle('model:cancel', (event) => {
    authorize(event)
    cancel(win)
  })
  ipcMain.handle(
    'model:probe',
    async (event, kind: 'probe' | 'list', input: ProfileInput): Promise<ProbeResult> => {
      authorize(event)
      if (kind !== 'list' && kind !== 'probe') return { error: '无效的操作。' }
      return run(30000, async (signal) => {
        const config = await connection(input, await read(), decrypt, kind === 'probe')
        if (kind === 'list') return { models: await listModels(config, signal) }
        return { message: await chat(config, signal) }
      })
    },
  )
  let recent: string[] = []
  function updateRecent(items: string[]) {
    recent = items
    win.webContents.send('desktop:recent', items)
  }
  ipcMain.on('desktop:clear', (event) => {
    if (event.senderFrame === win.webContents.mainFrame) updateRecent([])
  })
  win.webContents.on('did-finish-load', () => updateRecent(recent))
  async function runTask(
    owner: BrowserWindow,
    input: string,
    shown: ModelProfile | null,
  ): Promise<CommandResult> {
    const result = await run<CommandResult>(
      90000,
      async (signal) => {
        if (typeof input !== 'string' || !input.trim() || input.length > 3000)
          return { error: '请填写任务。' }
        const goal = input.trim()
        const local = localCommand(goal)
        if (local) return executeCommand(owner, local, false, signal)
        const saved = await read()
        if (!saved || !shown)
          return {
            error:
              '这句话需要模型理解。请先配置模型，或试试「打开微信」「在 B 站搜索 Vue3」「看看这个报错」。',
          }
        if (saved.model !== shown.model || !sameTarget(saved, shown))
          return { error: '模型设置已更改，请重新打开设置核对。' }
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
        signal.throwIfAborted()
        return runTaskLoop(
          goal,
          {
            decide: (prompt) => chat(config, signal, prompt),
            find: (query) => searchMenu(query, signal),
            open: (items) => openMenuApp(owner, items, signal),
            execute: (command) => executeCommand(owner, command, true, signal),
            progress: (status) => owner.webContents.send('task:progress', status),
          },
          signal,
        )
      },
      owner,
    )
    if (!('error' in result)) {
      const goal = input.trim()
      updateRecent([goal, ...recent.filter((item) => item !== goal)].slice(0, 12))
    }
    return result
  }
  ipcMain.handle('task:run', (event, input, shown) => {
    authorize(event)
    return runTask(win, input, shown)
  })
  ipcMain.handle('model:vision', async (event, input: VisionInput): Promise<VisionResult> => {
    authorize(event)
    return run(90000, async (signal) => {
      const saved = await read()
      if (!saved || !validQuestion(input, saved))
        return { error: '配置已变化或图片无效，请重新检查设置和截图。' }
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'BYOCursor · 确认发送',
        message: '将当前截图和问题发给此模型？',
        detail: `发送至：${endpoints(saved.baseUrl, saved).generate}\n模型：${saved.model}\n\n仅发送预览中的一张图片和问题。服务可能保存内容并计费，请确认不含隐私信息。`,
        buttons: ['取消', '确认发送'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (response !== 1) return { error: '已取消，未发送截图。' }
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
      const answer = await chat(config, signal, { prompt: input.prompt, image: input.image })
      return { answer }
    })
  })
  let saving = false
  ipcMain.handle('profile:save', async (event, input: ProfileInput): Promise<SaveResult> => {
    authorize(event)
    if (saving) return { error: '正在保存，请稍后重试。' }
    saving = true
    try {
      const record = await prepareProfile(input, await read(), (key) =>
        safeStorage.encryptStringAsync(key),
      )
      await writeFile(path + '.tmp', JSON.stringify(record), { mode: 0o600 })
      await rename(path + '.tmp', path)
      return { profile: publicProfile(record) }
    } catch {
      return { error: '无法保存。请检查服务地址、模型名称和系统加密服务。' }
    } finally {
      saving = false
    }
  })
  return {
    runTask,
    profileInfo,
    cancel,
    busy: () => !!active,
    recent: () => recent.filter((goal) => !/[\r\n]/.test(goal)),
    dismiss() {
      cancel(win)
      stopAgent()
    },
  }
}
