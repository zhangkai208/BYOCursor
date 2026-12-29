import { app, ipcMain, safeStorage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { prepareProfile, publicProfile, type StoredProfile } from './profile'
import type { ProfileInput, SaveResult } from '../shared/types'

export function bindSettings(win: BrowserWindow) {
  const path = join(app.getPath('userData'), 'model.json')
  function authorize(event: IpcMainInvokeEvent) {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      throw Error('Unauthorized frame')
    }
  }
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
