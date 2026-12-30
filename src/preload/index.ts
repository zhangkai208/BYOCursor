import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge, QuickBridge } from '../shared/types'

const api: DesktopBridge = {
  onRecent: (listener) => {
    ipcRenderer.on('desktop:recent', (_, items) => listener(items))
  },
  clearRecent: () => ipcRenderer.send('desktop:clear'),
  onHandoff: (listener) => {
    ipcRenderer.on('desktop:handoff', (_, item) => listener(item))
  },
  dialogOpen: (open) => ipcRenderer.send('desktop:dialog', open),
  shortcut: () => ipcRenderer.invoke('desktop:shortcut'),
  launch: () => ipcRenderer.send('desktop:launch'),
  onDismiss: (listener) => {
    ipcRenderer.on('desktop:dismiss', () => listener())
  },
  onTaskProgress: (listener) => {
    const receive = (_event: Electron.IpcRendererEvent, status: string) => listener(status)
    ipcRenderer.on('task:progress', receive)
    return () => {
      ipcRenderer.removeListener('task:progress', receive)
    }
  },
  runTask: (goal, shown) => ipcRenderer.invoke('task:run', goal, shown),
  startAgent: (ticket) => ipcRenderer.invoke('agent:start', ticket),
  previewAgent: () => ipcRenderer.invoke('agent:preview'),
  planAgent: (goal) => ipcRenderer.invoke('agent:plan', goal),
  applyAgent: (ticket) => ipcRenderer.invoke('agent:apply', ticket),
  stopAgent: () => ipcRenderer.invoke('agent:stop'),
  askImage: (input) => ipcRenderer.invoke('model:vision', input),
  listWindows: () => ipcRenderer.invoke('window:list'),
  armWindow: (ticket) => ipcRenderer.invoke('window:arm', ticket),
  probe: (kind, input) => ipcRenderer.invoke('model:probe', kind, input),
  cancelRequest: () => ipcRenderer.invoke('model:cancel'),
  loadProfile: () => ipcRenderer.invoke('profile:load'),
  saveProfile: (profile) => ipcRenderer.invoke('profile:save', profile),
}
if (process.argv.includes('--byo-quick')) {
  const quick: QuickBridge = {
    onShow: (listener) => {
      ipcRenderer.on('quick:show', (_, items) => listener(items))
    },
    onHide: (listener) => {
      ipcRenderer.on('quick:hide', () => listener())
    },
    onTaskProgress: api.onTaskProgress,
    loadProfile: () => ipcRenderer.invoke('quick:profile'),
    runTask: (goal, shown) => ipcRenderer.invoke('quick:run', goal, shown),
    dismiss: () => ipcRenderer.send('quick:dismiss'),
    openMain: (goal, settings) => ipcRenderer.send('quick:main', goal, settings),
  }
  contextBridge.exposeInMainWorld('quick', quick)
} else contextBridge.exposeInMainWorld('byocursor', api)
