<script setup lang="ts">
import { computed, ref, nextTick, onMounted } from 'vue'
import {
  ArrowUpRight,
  ArrowUp,
  ChevronDown,
  History,
  PanelLeft,
  Plus,
  Settings2,
  ScanLine,
  ShieldCheck,
  SquarePen,
  Search,
  FolderOpen,
  LoaderCircle,
  CheckCircle2,
  CircleAlert,
} from '@lucide/vue'
import CursorArt from './CursorArt.vue'
import ModelSettings from './ModelSettings.vue'
import VisionDialog from './VisionDialog.vue'
import type { ModelProfile } from '../../shared/types'
import { taskHint } from './taskHint'
import { localCommand } from '../../shared/command'
const examples = [
  { title: '搜索开源项目', icon: Search, text: '用 Chrome 在 GitHub 搜索 Electron 桌面应用' },
  { title: '打开下载目录', icon: FolderOpen, text: '打开下载文件夹' },
  { title: '分析窗口报错', icon: ScanLine, text: '帮我看看这个报错，说明原因和处理办法。' },
]
const collapsed = ref(false)
const shortcut = ref('')
const input = ref<HTMLTextAreaElement>()
const settings = ref<InstanceType<typeof ModelSettings>>()
const vision = ref<InstanceType<typeof VisionDialog>>()
const profile = ref<ModelProfile | null>(null)
const loadError = ref(false)
onMounted(async () => {
  if (!window.byocursor) return
  window.byocursor.onHandoff(({ goal, kind }) => {
    if (kind === 'recent') {
      remember(goal)
      return
    }
    if (kind === 'control' || kind === 'observe') {
      remember(goal)
      vision.value?.open(goal, kind === 'control')
    } else {
      if (goal) compose(goal)
      if (kind === 'settings') settings.value?.open()
    }
  })
  const dialogs = new MutationObserver(() =>
    window.byocursor.dialogOpen(!!document.querySelector('dialog[open]')),
  )
  dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
  window.byocursor.onDismiss(() => {
    for (const modal of Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')))
      modal.close()
  })
  shortcut.value = await window.byocursor.shortcut()
  try {
    profile.value = await window.byocursor.loadProfile()
  } catch {
    loadError.value = true
  }
})
const text = ref('')
const recent = ref<string[]>([])
const busy = ref(false)
const progress = ref('')
const message = ref('')
const error = ref('')
const local = computed(() => localCommand(text.value))
const hint = computed(() =>
  text.value.trim() ? taskHint(local.value, profile.value) : 'Enter 执行 · Shift + Enter 换行',
)
function remember(goal: string) {
  recent.value = [goal, ...recent.value.filter((item) => item !== goal)].slice(0, 12)
}
function compose(value = '') {
  if (busy.value) return
  text.value = value
  message.value = error.value = ''
  nextTick(() => input.value?.focus())
}
function onSaved(next: ModelProfile) {
  profile.value = next
  loadError.value = false
  error.value = ''
}
function keydown(event: KeyboardEvent) {
  if (
    event.key !== 'Enter' ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.isComposing ||
    event.keyCode === 229
  )
    return
  event.preventDefault()
  if (!event.repeat) void execute()
}
function windowLaunch() {
  window.byocursor.launch()
}
function windowCancel() {
  void window.byocursor.cancelRequest()
}
async function execute() {
  const goal = text.value.trim()
  if (!goal || busy.value) return
  message.value = error.value = ''
  if (!window.byocursor) {
    error.value = '请在 Windows 桌面端执行。'
    return
  }
  if (!local.value && !profile.value) {
    settings.value?.open()
    return
  }
  busy.value = true
  progress.value = ''
  const unsubscribe = window.byocursor.onTaskProgress((status) => {
    progress.value = status
  })
  try {
    const result = await window.byocursor.runTask(goal, profile.value ? { ...profile.value } : null)
    if ('error' in result) {
      error.value = result.error
      return
    }
    remember(goal)
    if ('window' in result) vision.value?.open(goal, result.window === 'control')
    else message.value = result.message
  } catch {
    error.value = '任务未完成，请检查桌面应用状态。'
  } finally {
    unsubscribe()
    busy.value = false
  }
}
</script>
<template>
  <div class="shell" :class="{ folded: collapsed }">
    <aside v-if="!collapsed">
      <div class="brand"><CursorArt small />BYOCursor</div>
      <button class="new" :disabled="busy" @click="compose()"><Plus :size="17" />新建任务</button>
      <div class="section">
        <History :size="14" />最近任务<button
          v-if="recent.length"
          class="ml-auto"
          @click="recent = []"
        >
          清空
        </button>
      </div>
      <div class="drafts">
        <span v-if="!recent.length" class="empty">仅保留本次会话</span>
        <button
          v-for="item in recent"
          :disabled="busy"
          :key="item"
          :title="item"
          @click="compose(item)"
        >
          <SquarePen :size="15" /><span class="truncate">{{ item }}</span>
        </button>
      </div>
      <button class="settings" :disabled="busy" @click="settings?.open()">
        <Settings2 :size="17" />模型设置
      </button>
    </aside>
    <main>
      <header>
        <button
          class="icon"
          :aria-label="collapsed ? '展开侧栏' : '收起侧栏'"
          @click="collapsed = !collapsed"
        >
          <PanelLeft :size="17" />
        </button>
        <span v-if="collapsed">BYOCursor</span><span class="badge">预览版</span>
        <button
          v-if="shortcut"
          class="badge"
          title="关闭窗口后仍在托盘运行，右键托盘图标可退出"
          @click="windowLaunch"
        >
          快速输入 · {{ shortcut }}
        </button>
      </header>
      <div class="center">
        <div class="workspace">
          <CursorArt />
          <h1>想让 AI 帮你做什么？</h1>
          <div class="composer">
            <textarea
              ref="input"
              v-model="text"
              aria-label="任务描述"
              :readonly="busy"
              maxlength="3000"
              placeholder="例如：用 Chrome 在 GitHub 搜索 Electron 桌面应用…"
              @input="message = error = ''"
              @keydown="keydown"
            />
            <div class="flex items-center justify-between gap-2">
              <button class="model min-w-0" :disabled="busy" @click="settings?.open()">
                <span class="dot" :class="{ configured: profile }"></span
                ><span class="truncate">{{
                  profile?.model ?? (loadError ? '读取设置失败' : '配置模型')
                }}</span
                ><ChevronDown :size="14" />
              </button>
              <button v-if="busy" class="model shrink-0" @click="windowCancel">
                <LoaderCircle class="animate-spin" :size="15" />取消
              </button>
              <button v-else class="primary control" :disabled="!text.trim()" @click="execute">
                {{ text.trim() && !local ? (profile ? '发送指令' : '配置模型') : '执行'
                }}<ArrowUp :size="16" />
              </button>
            </div>
            <div class="task-hint" aria-live="polite">
              {{ busy ? progress || '正在处理…' : hint }}
            </div>
          </div>
          <div
            v-if="message || error"
            class="result"
            :class="{ failure: error }"
            :role="error ? 'alert' : 'status'"
          >
            <component :is="error ? CircleAlert : CheckCircle2" :size="16" />{{ error || message }}
          </div>
          <div class="mt-5 text-xs text-gray-500">试试这些任务</div>
          <div class="examples">
            <button
              v-for="item in examples"
              :key="item.title"
              :disabled="busy"
              @click="compose(item.text)"
            >
              <span><component :is="item.icon" :size="17" /></span>{{ item.title
              }}<ArrowUpRight :size="14" />
            </button>
          </div>
        </div>
      </div>
      <footer><ShieldCheck :size="15" />关闭窗口后驻留托盘 · 右键托盘图标可退出</footer>
    </main>
    <VisionDialog ref="vision" :profile="profile" @settings="settings?.open()" />
    <ModelSettings ref="settings" :current="profile" @saved="onSaved" />
  </div>
</template>
