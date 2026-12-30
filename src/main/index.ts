import { installTray } from './tray'
import { bindQuick } from './quick'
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
  const { launch, open } = bindQuick(win, tasks, load)
  installTray(win, launch, open, tasks.dismiss)
  win.once('ready-to-show', () => win.show())
  load(win)
}
function load(win: BrowserWindow) {
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(createWindow)
app.on('window-all-closed', () => app.quit())
