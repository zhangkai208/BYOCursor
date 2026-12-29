import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge, NoteStage } from '../shared/types'

const api: DesktopBridge = {
  runNote: (task, target) => ipcRenderer.invoke('note:run', task, target),
  onNoteStage: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, stage: NoteStage) => callback(stage)
    ipcRenderer.on('note:stage', listener)
    return () => {
      ipcRenderer.removeListener('note:stage', listener)
    }
  },
  askImage: (input) => ipcRenderer.invoke('model:vision', input),
  listWindows: () => ipcRenderer.invoke('window:list'),
  armWindow: (ticket) => ipcRenderer.invoke('window:arm', ticket),
  probe: (kind, input) => ipcRenderer.invoke('model:probe', kind, input),
  cancelRequest: () => ipcRenderer.invoke('model:cancel'),
  loadProfile: () => ipcRenderer.invoke('profile:load'),
  saveProfile: (profile) => ipcRenderer.invoke('profile:save', profile),
}
contextBridge.exposeInMainWorld('byocursor', api)
