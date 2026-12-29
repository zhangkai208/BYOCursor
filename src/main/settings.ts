import { endpoints, sameTarget, wireOptions } from '../shared/protocol'
import { validQuestion } from './vision'
import { bindCapture } from './capture'
import { connection, listModels, chat, messageFor, planNote } from './provider'
import {
  app,
  dialog,
  ipcMain,
  safeStorage,
  globalShortcut,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron'
import { writeNote } from './notepad'
import { join } from 'node:path'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { prepareProfile, publicProfile, type StoredProfile } from './profile'
import type {
  NoteStage,
  NoteResult,
  ModelProfile,
  ProfileInput,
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
  bindCapture(win, authorize)
  async function read(): Promise<StoredProfile | null> {
    try {
      return JSON.parse(await readFile(path, 'utf8'))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw Error('无法读取本地模型设置')
    }
  }
  ipcMain.handle('profile:load', async (event) => {
    authorize(event)
    const profile = await read()
    return profile ? publicProfile(profile) : null
  })
  const decrypt = async (cipher: string) =>
    (await safeStorage.decryptStringAsync(Buffer.from(cipher, 'base64'))).result
  let active: AbortController | null = null
  async function run<T>(timeout: number, job: (signal: AbortSignal) => Promise<T>) {
    if (active) return { error: '请先结束当前请求。' }
    const controller = new AbortController()
    active = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)])
    try {
      const result = await job(signal)
      signal.throwIfAborted()
      return result
    } catch (error) {
      return { error: controller.signal.aborted ? '请求已取消。' : messageFor(error) }
    } finally {
      active = null
    }
  }
  win.on('closed', () => active?.abort())
  win.webContents.on('did-start-navigation', () => active?.abort())
  ipcMain.handle('model:cancel', (event) => {
    authorize(event)
    active?.abort()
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
  ipcMain.handle(
    'note:run',
    async (event, task: string, target: ModelProfile): Promise<NoteResult> => {
      authorize(event)
      if (
        typeof task !== 'string' ||
        !task.trim() ||
        task.length > 3000 ||
        !target ||
        !win.isFocused()
      )
        return { error: '请在 BYOCursor 前台输入写作任务。' }
      if (process.platform !== 'win32') return { error: '记事本执行仅支持 Windows。' }
      const shortcut = 'Control+Alt+F8'
      let submitted = false
      const result = await run<NoteResult>(90000, async (signal) => {
        const cancel = active!
        if (!globalShortcut.register(shortcut, () => cancel.abort()))
          return { error: '停止快捷键 Ctrl + Alt + F8 被占用，未启动任务。' }
        try {
          const saved = await read()
          if (!saved || saved.model !== target.model || !sameTarget(saved, target))
            return { error: '模型配置已变化，请重新检查设置。' }
          const progress = (stage: NoteStage) => {
            if (stage === 'writing') submitted = true
            if (!signal.aborted && !win.isDestroyed()) win.webContents.send('note:stage', stage)
          }
          const config = await connection(
            { ...publicProfile(saved), apiKey: '', keepKey: true },
            saved,
            decrypt,
          )
          signal.throwIfAborted()
          progress('planning')
          const text = await planNote(config, task.trim(), signal)
          signal.throwIfAborted()
          if (!win.isFocused()) return { error: 'BYOCursor 已离开前台，未操作记事本。' }
          progress('opening')
          const executable = join(
            app.isPackaged ? process.resourcesPath : join(__dirname, '..'),
            'controller',
            'NotepadController.exe',
          )
          return await writeNote(executable, text, signal, progress)
        } finally {
          globalShortcut.unregister(shortcut)
        }
      })
      if (submitted && 'error' in result)
        return { error: result.error + ' 请确认当前标签页，已写入的文字不会自动撤销。' }
      return result
    },
  )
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
}
