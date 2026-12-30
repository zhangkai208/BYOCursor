import { installTray, showMain } from './tray'
import { bindSettings } from './settings'
import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'

function createWindow() {
  const win = new BrowserWindow({
    title: 'BYOCursor',
    width: 1140,
    height: 768,
    minWidth: 820,
    minHeight: 600,
    show: false,
    backgroundColor: '#fafbfc',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#34373d', height: 44 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  const tasks = bindSettings(win)
  const open = () => showMain(win)
  installTray(win, open, open, tasks.dismiss)
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.once('ready-to-show', () => win.show())
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(createWindow)
app.on('window-all-closed', () => app.quit())
