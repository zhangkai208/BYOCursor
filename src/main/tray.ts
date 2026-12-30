import { app, globalShortcut, ipcMain, Menu, nativeImage, Tray, type BrowserWindow } from 'electron'

const shortcut = 'Ctrl+Alt+Space'

// Pixel cursor in the same colours as CursorArt. Electron uses BGRA on Windows.
function trayIcon() {
  const rows = [
    '                ',
    '                ',
    '   ##      #    ',
    '   ####   ###   ',
    '   ######  #    ',
    '   ########     ',
    '    #########   ',
    '    ##########  ',
    '    ######      ',
    '    #####       ',
    '     ###        ',
    '     ##         ',
    '     #          ',
    '                ',
    '                ',
    '                ',
  ]
  const pixels = Buffer.alloc(16 * 16 * 4)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (Math.min(x, 15 - x) + Math.min(y, 15 - y) < 2) continue
      pixels.writeUInt32LE(rows[y][x] === '#' ? 0xffffffff : 0xff5159dc, 4 * (y * 16 + x))
    }
  return nativeImage.createFromBitmap(pixels, { width: 16, height: 16 })
}

export function showMain(win: BrowserWindow) {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

export function installTray(
  win: BrowserWindow,
  launch: () => void,
  open: () => void,
  dismiss: () => void,
) {
  const tray = new Tray(trayIcon())
  let quitting = false
  const registered = globalShortcut.register(shortcut, launch)
  const label = registered ? shortcut : '快捷键被占用，请点击托盘图标'
  tray.setToolTip('BYOCursor · ' + (registered ? shortcut + ' 快速输入' : '点击快速输入'))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: registered ? '快速输入    ' + shortcut : '快速输入', click: launch },
      { label: '打开主界面', click: open },
      { type: 'separator' },
      { label: '退出 BYOCursor', click: () => app.quit() },
    ]),
  )
  tray.on('click', launch)
  app.on('second-instance', open)
  ipcMain.handle('desktop:shortcut', (event) => {
    if (event.senderFrame === win.webContents.mainFrame) return label
  })
  ipcMain.on('desktop:launch', (event) => {
    if (event.senderFrame === win.webContents.mainFrame) launch()
  })
  win.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    dismiss()
    win.hide()
    win.webContents.send('desktop:dismiss')
  })
  app.once('before-quit', () => {
    quitting = true
  })
  app.once('will-quit', () => {
    if (registered) globalShortcut.unregister(shortcut)
    tray.destroy()
  })
}
