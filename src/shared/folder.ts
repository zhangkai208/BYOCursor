// Platform identifiers, not absolute paths: Windows can redirect these folders.
export const folders = {
  desktop: '桌面',
  downloads: '下载',
  documents: '文档',
  pictures: '图片',
  music: '音乐',
  videos: '视频',
}
type Folder = keyof typeof folders
export type FolderCommand = { action: 'folder'; root: Folder; child?: string }
export function folderLabel(cmd: FolderCommand) {
  return `${folders[cmd.root]}文件夹${cmd.child ? ' → ' + cmd.child : ''}`
}

// The only optional parameter is one literal directory name, never a path.
function validName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 255 &&
    name === name.trim() &&
    !/[<>:"/\\|?*\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff]|\.$/u.test(
      name,
    ) &&
    !/^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/i.test(name)
  )
}
export function modelFolder(
  item: Record<string, unknown>,
  goal: string,
): FolderCommand | undefined {
  const { root, child } = item
  if (typeof root !== 'string' || !Object.hasOwn(folders, root)) return
  if (Object.keys(item).some((k) => !['action', 'root', 'child'].includes(k))) return
  if (child === undefined || child === '') return { action: 'folder', root: root as Folder }
  if (validName(child) && goal.includes(child))
    return { action: 'folder', root: root as Folder, child }
}
export function localFolder(text: string): FolderCommand | { action: 'unknown' } | undefined {
  const match = text.match(
    /^(?:打开|开启|进入|前往|转到|去|切到|带我去|启动|运行)(?:一下)?\s*(?:我的)?\s*(.+?)\s*(?:文件夹|目录)?$/i,
  )
  if (!match) return
  const target = match[1].trim()
  for (const root of Object.keys(folders) as Folder[]) {
    for (const alias of [folders[root], root]) {
      if (!target.toLowerCase().startsWith(alias)) continue
      const suffix = target.slice(alias.length).trim()
      if (!suffix || suffix === '的' || suffix === '文件夹' || suffix === '目录')
        return { action: 'folder', root }
      // Require an explicit folder request to avoid treating e.g. a desktop app as a folder.
      if (!/(?:文件夹|目录)$/.test(text)) continue
      const sub = suffix
        .match(/^(?:文件夹|目录)?(?:上|里|中|下)(?:面)?(?:的)?\s*(.+)$/)?.[1]
        ?.trim()
      if (!sub) continue
      const child = sub.replace(/^(?:「(.+)」|“(.+)”|"(.+)")$/, '$1$2$3')
      if (!validName(child)) return { action: 'unknown' }
      return { action: 'folder', root, child }
    }
  }
}
