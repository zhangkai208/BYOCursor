import { app, BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import type { Handoff, ModelProfile } from '../shared/types'
import type { bindSettings } from './settings'
import { showMain } from './tray'

export function bindQuick(
  main: BrowserWindow,
  tasks: ReturnType<typeof bindSettings>,
  load: (window: BrowserWindow) => void,
) {
  const quick = new BrowserWindow({
    title: 'BYOCursor · 快速输入',
    width: 660,
    height: 116,
    frame: false,
    show: false,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: ['--byo-quick'],
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  })
  let running = false
  let modal = false
  let quitting = false
  let ready = false
  let requested = false
  const sender = (event: IpcMainInvokeEvent) =>
    event.sender === quick.webContents &&
    event.senderFrame === quick.webContents.mainFrame &&
    quick.isVisible()
  function dismiss() {
    requested = false
    tasks.cancel(quick)
    quick.hide()
  }
  function open() {
    if (running) {
      quick.focus()
      return
    }
    dismiss()
    showMain(main)
  }
  function launch() {
    if (running) {
      quick.focus()
      return
    }
    if (modal || tasks.busy() || main.webContents.isLoadingMainFrame()) return open()
    if (quick.isVisible() && quick.isFocused()) return dismiss()
    if (!ready) {
      requested = true
      return
    }
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const width = Math.min(660, area.width)
    quick.setBounds({
      width,
      height: 116,
      x: area.x + Math.round((area.width - width) / 2),
      y: area.y + Math.max(0, Math.round((area.height - 116) * 0.34)),
    })
    quick.show()
    quick.focus()
    quick.webContents.send('quick:show', tasks.recent())
  }
  function handoff(item: Handoff) {
    quick.hide()
    showMain(main)
    main.webContents.send('desktop:handoff', item)
  }
  ipcMain.on('desktop:dialog', (event, value) => {
    if (event.senderFrame !== main.webContents.mainFrame) return
    modal = value === true
    if (modal && quick.isVisible()) dismiss()
  })
  main.webContents.on('did-start-navigation', () => {
    modal = false
  })
  ipcMain.handle('quick:profile', (event) => (sender(event) ? tasks.profileInfo() : null))
  ipcMain.handle('quick:run', async (event, goal: string, profile: ModelProfile | null) => {
    if (!sender(event) || running || modal) return { error: '请先结束当前任务。' }
    running = true
    try {
      const result = await tasks.runTask(quick, goal, profile)
      if (!('error' in result) && quick.isVisible()) {
        if ('window' in result) handoff({ goal, kind: result.window })
        else quick.hide()
      }
      return result
    } finally {
      running = false
    }
  })
  ipcMain.on('quick:main', (event, goal, settings) => {
    if (
      event.senderFrame !== quick.webContents.mainFrame ||
      running ||
      !quick.isVisible() ||
      typeof goal !== 'string' ||
      goal.length > 3000
    )
      return
    handoff({ goal, kind: settings === true ? 'settings' : 'draft' })
  })
  ipcMain.on('quick:dismiss', (event) => {
    if (event.senderFrame === quick.webContents.mainFrame) dismiss()
  })
  quick.on('hide', () => {
    if (!quitting && !quick.webContents.isDestroyed()) quick.webContents.send('quick:hide')
  })
  quick.on('blur', () => {
    // Windows can deliver the previous blur after the next show().
    if (!running && quick.isVisible() && !quick.isFocused()) quick.hide()
  })
  quick.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      dismiss()
    }
  })
  quick.webContents.on('render-process-gone', () => {
    dismiss()
    quick.reload()
  })
  quick.webContents.on('did-start-navigation', () => {
    ready = false
    tasks.cancel(quick)
  })
  quick.webContents.on('did-finish-load', () => {
    ready = true
    if (requested) {
      requested = false
      launch()
    }
  })
  app.once('before-quit', () => {
    quitting = true
    tasks.cancel(quick)
  })
  load(quick)
  return { launch, open }
}
