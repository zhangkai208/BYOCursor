<script setup lang="ts">
import { ref, nextTick, onMounted, onUnmounted, watch } from 'vue'
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  Calculator,
  FilePenLine,
  Play,
  Square,
  ListChecks,
  CalendarDays,
  LoaderCircle,
  History,
  PanelLeft,
  Plus,
  Settings2,
  ScanLine,
  ShieldCheck,
  SquarePen,
  TableProperties,
} from '@lucide/vue'
import CursorArt from './CursorArt.vue'

import ModelSettings from './ModelSettings.vue'
import VisionDialog from './VisionDialog.vue'
import type { ModelProfile, NoteStage } from '../../shared/types'

const notes = [
  {
    title: '人工智能短文',
    icon: FilePenLine,
    text: '打开记事本，写一篇 200 字左右的人工智能科普短文，举两个生活中的例子。',
  },
  {
    title: '周末计划',
    icon: CalendarDays,
    text: '在记事本里写一份轻松的周末计划，分周六和周日，安排运动、阅读和休息。',
  },
  {
    title: '出差清单',
    icon: ListChecks,
    text: '在记事本列一份为期三天的出差打包清单，按证件、衣物、电子设备分类。',
  },
]
const examples = [
  {
    title: '计算器运算',
    icon: Calculator,
    text: '请读出截图中计算器显示的数字。若能看到算式，请一并核对；看不清请直说，不要猜测。',
  },
  {
    title: '记事本草稿',
    icon: FilePenLine,
    text: '请根据记事本截图，按「今日完成、问题、明日计划」整理一份工作日报草稿。',
  },
  {
    title: '订单提取',
    icon: TableProperties,
    text: '请提取订单截图中的订单编号、客户名称、商品和数量，缺失的字段留空。',
  },
]
const collapsed = ref(false)
const input = ref<HTMLTextAreaElement>()
const settings = ref<InstanceType<typeof ModelSettings>>()
const vision = ref<InstanceType<typeof VisionDialog>>()
const profile = ref<ModelProfile | null>(null)
const loadError = ref(false)
onMounted(async () => {
  if (!window.byocursor) return
  try {
    profile.value = await window.byocursor.loadProfile()
  } catch {
    loadError.value = true
  }
})
const mode = ref<'note' | 'vision'>('note')
const running = ref(false)
const stopping = ref(false)
const report = ref('')
const failed = ref(false)
const stages = ref<NoteStage[]>([])
const labels: Record<NoteStage, string> = {
  planning: '生成正文',
  opening: '打开记事本',
  ready: '新建空白页',
  writing: '写入正文',
  verifying: '读回核对',
}
const unsubscribe = window.byocursor?.onNoteStage((stage) => {
  if (running.value) stages.value.push(stage)
})
onUnmounted(() => unsubscribe?.())
const text = ref('')
watch([mode, text, profile], () => {
  if (!running.value) {
    report.value = ''
    stages.value = []
  }
})
function switchMode(next: 'note' | 'vision') {
  if (running.value || mode.value === next) return
  mode.value = next
  if ([...notes, ...examples].some((item) => item.text === text.value)) compose()
}
async function start() {
  if (running.value || !text.value.trim()) return
  if (!profile.value) {
    settings.value?.open()
    return
  }
  report.value = ''
  stages.value = []
  failed.value = false
  running.value = true
  try {
    const result = await window.byocursor.runNote(text.value.trim(), { ...profile.value })
    if ('error' in result) {
      failed.value = true
      report.value = result.error
    } else report.value = '已写入并核对 ' + result.written + ' 个字符。文稿留在记事本，未执行保存。'
  } catch {
    failed.value = true
    report.value = '桌面服务连接中断，请检查记事本后再试。'
  } finally {
    running.value = false
    stopping.value = false
  }
}
async function stop() {
  stopping.value = true
  try {
    await window.byocursor.cancelRequest()
  } catch {
    stopping.value = false
    report.value = '停止请求失败，请按 Ctrl + Alt + F8。'
  }
}
const drafts = ref<string[]>([])
const saved = ref(false)
function compose(value = '') {
  if (running.value) return
  text.value = value
  saved.value = false
  nextTick(() => input.value?.focus())
}
function saveDraft() {
  const value = text.value.trim()
  if (!value) return
  drafts.value = [value, ...drafts.value.filter((d) => d !== value)]
  saved.value = true
}
function onSaved(next: ModelProfile) {
  profile.value = next
  loadError.value = false
}
</script>

<template>
  <div class="shell" :class="{ folded: collapsed }">
    <aside v-if="!collapsed">
      <div class="brand"><CursorArt small />BYOCursor</div>
      <button class="new" :disabled="running" @click="compose()">
        <Plus :size="17" />新建任务
      </button>
      <div class="section"><History :size="14" />本次草稿</div>
      <div class="drafts">
        <span v-if="!drafts.length" class="empty">还没有保存的草稿</span>
        <button
          v-for="draft in drafts"
          :key="draft"
          :disabled="running"
          :title="draft"
          @click="compose(draft)"
        >
          <SquarePen :size="15" /><span class="truncate">{{ draft }}</span>
        </button>
      </div>
      <button class="settings" :disabled="running" @click="settings?.open()">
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
      </header>
      <div class="center">
        <div class="workspace">
          <CursorArt />
          <h1>{{ mode === 'note' ? '想让记事本写点什么？' : '想了解哪个窗口？' }}</h1>
          <div class="modes" role="group" aria-label="任务模式">
            <button :disabled="running" :aria-pressed="mode === 'note'" @click="switchMode('note')">
              <FilePenLine :size="15" />记事本执行
            </button>
            <button
              :disabled="running"
              :aria-pressed="mode === 'vision'"
              @click="switchMode('vision')"
            >
              <ScanLine :size="15" />截图问答
            </button>
          </div>
          <div class="composer">
            <textarea
              ref="input"
              v-model="text"
              aria-label="任务描述"
              maxlength="3000"
              :disabled="running"
              :placeholder="
                mode === 'note'
                  ? '例如：打开记事本，帮我写一篇 200 字的人工智能短文…'
                  : '输入问题，然后选择一个窗口…'
              "
              @input="saved = false"
              @keydown.ctrl.enter.prevent="saveDraft"
            />
            <div class="flex items-center justify-between gap-3">
              <button class="model mr-auto min-w-0" :disabled="running" @click="settings?.open()">
                <span class="dot" :class="{ configured: profile }"></span
                ><span class="truncate">{{
                  profile?.model ?? (loadError ? '读取设置失败' : '配置模型')
                }}</span
                ><ChevronDown :size="14" />
              </button>
              <button
                class="model draft-action"
                title="保存到本次会话 (Ctrl + Enter)"
                :disabled="running || !text.trim() || saved"
                @click="saveDraft"
              >
                <component :is="saved ? Check : Bookmark" :size="15" />{{
                  saved ? '已保存' : '保存草稿'
                }}
              </button>
              <button v-if="running" class="primary stop-task" :disabled="stopping" @click="stop">
                <Square :size="14" />{{ stopping ? '停止中…' : '停止执行' }}
              </button>
              <button
                v-else-if="mode === 'note'"
                class="primary run-note"
                :disabled="!text.trim()"
                @click="start"
              >
                <Play :size="15" />{{ profile ? '开始执行' : '先配置模型' }}
              </button>
              <button
                v-show="mode === 'vision'"
                class="primary capture"
                @click="vision?.open(text)"
              >
                <ScanLine :size="16" />选择窗口
              </button>
            </div>
          </div>
          <div v-if="mode === 'note'" class="task-info" role="status" aria-live="polite">
            <div v-if="running" class="task-live">
              <LoaderCircle :size="15" class="animate-spin" />{{
                stopping ? '停止中' : '执行中，请勿切换窗口'
              }}
              · Ctrl + Alt + F8 停止
            </div>
            <ol v-if="stages.length">
              <li v-for="step in stages" :key="step">{{ labels[step] }}</li>
            </ol>
            <p v-if="report" :class="{ failed }">{{ report }}</p>
            <span v-if="!running && !report"
              >点击执行会把任务文字发给所选模型，并写入记事本的新标签页。</span
            >
          </div>
          <div v-if="!running" class="examples">
            <button
              v-for="item in mode === 'note' ? notes : examples"
              :key="item.title"
              @click="compose(item.text)"
            >
              <span><component :is="item.icon" :size="17" /></span>{{ item.title
              }}<ArrowUpRight :size="14" />
            </button>
          </div>
        </div>
      </div>
      <footer>
        <ShieldCheck :size="15" />{{
          mode === 'note'
            ? '只写新标签页 · 不截图、不执行保存 · Ctrl + Alt + F8 停止'
            : '截图先在本地预览，确认后才会发送 · 不会操作电脑'
        }}
      </footer>
    </main>
    <VisionDialog ref="vision" :profile="profile" @settings="settings?.open()" />
    <ModelSettings ref="settings" :current="profile" @saved="onSaved" />
  </div>
</template>
