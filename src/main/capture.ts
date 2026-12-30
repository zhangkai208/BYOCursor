import { desktopCapturer, ipcMain, BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { WindowTickets, resolveWindow } from './tickets'

export function bindCapture(win: BrowserWindow, authorize: (event: IpcMainInvokeEvent) => void) {
  const tickets = new WindowTickets()
  const { session } = win.webContents
  const sources = () =>
    desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    })
  win.webContents.on('did-start-navigation', () => tickets.clear())
  ipcMain.handle('window:list', async (event) => {
    authorize(event)
    const windows = await sources()
    const own = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()))
    return tickets.list(
      windows.filter((item) => !own.has(item.id)),
      win.getMediaSourceId(),
    )
  })
  ipcMain.handle('window:arm', (event, ticket: string) => {
    authorize(event)
    return tickets.arm(ticket)
  })
  session.setPermissionCheckHandler(
    (contents, permission) =>
      permission === 'display-capture' && contents === win.webContents && tickets.pending,
  )
  session.setPermissionRequestHandler((contents, permission, reply, details) => {
    const types = (details as Electron.MediaAccessPermissionRequest).mediaTypes
    reply(
      permission === 'display-capture' &&
        contents === win.webContents &&
        details.isMainFrame &&
        tickets.pending &&
        !!types?.includes('video') &&
        !types.includes('audio'),
    )
  })
  session.setDisplayMediaRequestHandler(async (req, reply) => {
    const selected = tickets.take()
    if (
      !selected ||
      req.frame !== win.webContents.mainFrame ||
      !req.userGesture ||
      req.audioRequested ||
      !req.videoRequested
    ) {
      reply(null)
      return
    }
    try {
      const source = resolveWindow(await sources(), selected)
      if (!source || win.isDestroyed() || req.frame !== win.webContents.mainFrame) {
        reply(null)
        return
      }
      reply({ video: source })
    } catch {
      reply(null)
    }
  })
  return async (ticket: string) => {
    if (!tickets.arm(ticket)) return
    const selected = tickets.take()
    if (!selected || !resolveWindow(await sources(), selected)) return
    return selected
  }
}
