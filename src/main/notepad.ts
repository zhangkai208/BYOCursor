import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { NoteResult, NoteStage } from '../shared/types'

const failures: Record<number, string> = {
  10: '未找到支持的 Windows 11 记事本，请检查安装或更新记事本。',
  11: '未能激活记事本或找到新建按钮。请关闭记事本里的弹窗，保持窗口可见再试。',
  12: '无法确认新标签页仍为空白且在前台，已停止。',
  13: '正文传输未完成，已停止。',
  14: '已尝试写入但未能核对，请检查记事本。不会自动重试。',
}

export function writeNote(
  executable: string,
  text: string,
  signal: AbortSignal,
  progress: (stage: NoteStage) => void,
): Promise<NoteResult> {
  signal.throwIfAborted()
  return new Promise((resolve) => {
    const child = spawn(executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    let state: 'starting' | 'ready' | 'writing' | 'verifying' | 'verified' = 'starting'
    let delay: ReturnType<typeof setTimeout> | undefined
    let timedOut = false
    const stop = () => {
      clearTimeout(delay)
      child.kill()
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, 18000)
    signal.addEventListener('abort', stop, { once: true })
    child.stdin.on('error', stop)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      if (signal.aborted || timedOut) return
      if (line === 'ready' && state === 'starting') {
        state = 'ready'
        progress('ready')
        // Leave time to cancel after seeing the new tab. The helper rechecks it before writing.
        delay = setTimeout(() => {
          if (signal.aborted || timedOut || state !== 'ready' || !child.stdin.writable) return
          state = 'writing'
          progress('writing')
          child.stdin.end(Buffer.from(text, 'utf8').toString('base64') + '\ncommit\n')
        }, 1500)
      } else if (line === 'verifying' && state === 'writing') {
        state = 'verifying'
        progress('verifying')
      } else if (line === 'verified' && state === 'verifying') state = 'verified'
      else stop()
    })
    child.on('error', () => {
      /* close also fires on a launch error */
    })
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      clearTimeout(delay)
      lines.close()
      if (timedOut) return resolve({ error: '记事本操作超时，请检查窗口。不会自动重试。' })
      if (!signal.aborted && code === 0 && state === 'verified')
        return resolve({ written: text.length })
      resolve({
        error: failures[code ?? -1] ?? '记事本控制器未完成。请检查记事本窗口及版本，避免重复写入。',
      })
    })
  })
}
