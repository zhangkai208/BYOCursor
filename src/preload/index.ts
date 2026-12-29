import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge } from '../shared/types'

const api: DesktopBridge = {
  loadProfile: () => ipcRenderer.invoke('profile:load'),
  saveProfile: (profile) => ipcRenderer.invoke('profile:save', profile),
}
contextBridge.exposeInMainWorld('byocursor', api)
