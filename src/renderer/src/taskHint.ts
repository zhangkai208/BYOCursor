import type { ModelProfile } from '../../shared/types'
import { folderLabel } from '../../shared/folder'
import { applications, destinations, type Command } from '../../shared/command'
export function taskHint(cmd: Command | undefined, profile: ModelProfile | null) {
  if (!cmd)
    return profile
      ? `发送任务、匹配的应用名及步骤结果至 ${new URL(profile.baseUrl).host} · 最多 5 轮`
      : '这条指令需要配置模型'
  switch (cmd.action) {
    case 'folder':
      return `本地打开 · ${folderLabel(cmd)}`
    case 'lookup':
      return '本地查找开始菜单 · 确认后启动，不调用模型'
    case 'open':
      return `本地打开 · ${applications[cmd.app]}`
    case 'web':
      return `${cmd.query ? '搜索' : '打开'} ${destinations[cmd.site].name} · 不调用模型`
    case 'url':
      return '确认网址后打开 · 不调用模型'
    case 'observe':
      return '选择窗口或粘贴图片 · 只读问答'
    case 'control':
      return '选择窗口 · 点击前逐步确认'
    default:
      return '未识别到可用动作'
  }
}
