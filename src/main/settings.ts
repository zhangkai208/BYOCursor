import { bindCapture } from './capture'
import { connection, listModels, chat, messageFor } from './provider'
import { app, ipcMain, safeStorage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { prepareProfile, publicProfile, type StoredProfile } from './profile'
import type { ProfileInput, SaveResult, ProbeResult } from '../shared/types'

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
