import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, join, normalize, relative, isAbsolute } from 'node:path'
import { appNameKey, validAppQuery } from '../shared/apps.ts'

export type MenuSource = {
  menus: string[]
  installs: string[]
  readLink: (path: string) => { target: string; args?: string }
}
export type MenuApp = { name: string; link: string; file: string }
const unsafeText = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const maintenance =
  /卸载|安装|更新|修复|命令提示符|终端|控制台|unins|install|setup|updat|repair|remove|powershell|terminal/i
const utilities =
  /^(?:cmd|pwsh|wscript|cscript|mshta|rundll32|regsvr32|regedit|msiexec|mmc|wt|wsl|bash|sh|git-bash|git-cmd|node|pythonw?[\d.]*|javaw?|ruby|perl|php|electron|conhost)\.exe$/i
function localPath(path: string) {
  return (
    /^[a-z]:\\/i.test(path) &&
    !unsafeText.test(path) &&
    !path.slice(2).includes(':') &&
    normalize(path) === path
  )
}
function inside(root: string, file: string) {
  const rel = relative(root, file)
  return rel !== '' && !isAbsolute(rel) && !rel.startsWith('..')
}
async function unchanged(path: string) {
  return (await realpath(path)).toLowerCase() === path.toLowerCase()
}
// Never execute a shortcut. Resolve a matching name locally and discard its launch settings.
async function resolveApp(source: MenuSource, link: string): Promise<MenuApp | undefined> {
  try {
    if (!(await lstat(link)).isFile() || !(await unchanged(link))) return
    const name = basename(link).slice(0, -4)
    const { target: file, args } = source.readLink(link)
    if (
      args ||
      !localPath(file) ||
      !/\.exe$/i.test(file) ||
      maintenance.test(file) ||
      utilities.test(basename(file))
    )
      return
    if (!source.installs.some((root) => localPath(root) && inside(root, file))) return
    if (!(await lstat(file)).isFile() || !(await unchanged(file))) return
    return { name, link, file }
  } catch {
    return
  }
}
export async function recheckApp(source: MenuSource, item: MenuApp) {
  const current = await resolveApp(source, item.link)
  return current?.file === item.file
}
export async function findApps(
  source: MenuSource,
  query: string,
  signal: AbortSignal,
): Promise<MenuApp[]> {
  if (!validAppQuery(query)) return []
  const key = appNameKey(query)
  const dirs = source.menus.filter(localPath).map((path) => ({ path, depth: 0 }))
  const matches: { link: string; exact: boolean }[] = []
  let entries = 0
  for (let i = 0; i < dirs.length && i < 256 && entries < 5000; i++) {
    signal.throwIfAborted()
    const { path, depth } = dirs[i]
    try {
      if (!(await unchanged(path))) continue
      for (const entry of await readdir(path, { withFileTypes: true })) {
        if (++entries > 5000) break
        if (entry.isSymbolicLink() || unsafeText.test(entry.name)) continue
        const link = join(path, entry.name)
        if (entry.isDirectory() && depth < 4) dirs.push({ path: link, depth: depth + 1 })
        if (!entry.isFile() || !/\.lnk$/i.test(entry.name)) continue
        const name = entry.name.slice(0, -4)
        const label = appNameKey(name)
        if (label.includes(key) && name.length <= 80 && !maintenance.test(name))
          matches.push({ link, exact: label === key })
      }
    } catch {
      /* A missing or inaccessible menu doesn't block the other one. */
    }
  }
  matches.sort((a, b) => Number(b.exact) - Number(a.exact) || a.link.localeCompare(b.link))
  const found = new Map<string, MenuApp>()
  for (const { link } of matches.slice(0, 32)) {
    signal.throwIfAborted()
    const item = await resolveApp(source, link)
    if (item && !found.has(item.file.toLowerCase())) found.set(item.file.toLowerCase(), item)
    if (found.size === 5) break
  }
  signal.throwIfAborted()
  return [...found.values()]
}
