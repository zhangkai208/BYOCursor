<script setup lang="ts">
import { ref, nextTick, onMounted } from 'vue'
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  Info,
  MousePointerClick,
  History,
  PanelLeft,
  Plus,
  Settings2,
  ScanLine,
  ShieldCheck,
  SquarePen,
  CalendarDays,
} from '@lucide/vue'
import CursorArt from './CursorArt.vue'

import ModelSettings from './ModelSettings.vue'
import VisionDialog from './VisionDialog.vue'
import type { ModelProfile } from '../../shared/types'

const examples = [
  { title: '查看版本', icon: Info, text: '打开关于页面，告诉我当前应用的版本号。' },
  { title: '查看下个月', icon: CalendarDays, text: '把日历翻到下个月，告诉我第一天是星期几。' },
  { title: '翻到下一页', icon: ArrowUpRight, text: '点击下一页，告诉我新页面的标题。' },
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
const text = ref('')
const drafts = ref<string[]>([])
const saved = ref(false)
function compose(value = '') {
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
      <button class="new" @click="compose()"><Plus :size="17" />新建任务</button>
      <div class="section"><History :size="14" />本次草稿</div>
      <div class="drafts">
        <span v-if="!drafts.length" class="empty">还没有保存的草稿</span>
        <button v-for="draft in drafts" :key="draft" :title="draft" @click="compose(draft)">
          <SquarePen :size="15" /><span class="truncate">{{ draft }}</span>
        </button>
      </div>
      <button class="settings" @click="settings?.open()"><Settings2 :size="17" />模型设置</button>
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
          <h1>想让 AI 帮你做什么？</h1>
          <div class="composer">
            <textarea
              ref="input"
              v-model="text"
              aria-label="任务描述"
              maxlength="3000"
              placeholder="描述目标，例如：帮我翻到下一页，看看标题是什么…"
              @input="saved = false"
              @keydown.ctrl.enter.prevent="saveDraft"
            />
            <div class="flex items-center justify-between gap-2">
              <button class="model mr-auto min-w-0" @click="settings?.open()">
                <span class="dot" :class="{ configured: profile }"></span
                ><span class="truncate">{{
                  profile?.model ?? (loadError ? '读取设置失败' : '配置模型')
                }}</span
                ><ChevronDown :size="14" />
              </button>
              <button
                class="model draft-action"
                title="保存到本次会话 (Ctrl + Enter)"
                :disabled="!text.trim() || saved"
                @click="saveDraft"
              >
                <component :is="saved ? Check : Bookmark" :size="15" />{{
                  saved ? '已保存' : '保存草稿'
                }}
              </button>
              <button class="model capture" @click="vision?.open(text)">
                <ScanLine :size="16" />截图问答</button
              ><button
                class="primary control"
                :disabled="!text.trim()"
                @click="vision?.open(text, true)"
              >
                <MousePointerClick :size="16" />AI 操控
              </button>
            </div>
          </div>
          <div class="mt-5 text-xs text-gray-500">试试这些任务 · 请选择有对应按钮的窗口</div>
          <div class="examples">
            <button v-for="item in examples" :key="item.title" @click="compose(item.text)">
              <span><component :is="item.icon" :size="17" /></span>{{ item.title
              }}<ArrowUpRight :size="14" />
            </button>
          </div>
        </div>
      </div>
      <footer><ShieldCheck :size="15" />仅操作选定窗口 · AI 每次建议一个按钮，确认后才点击</footer>
    </main>
    <VisionDialog ref="vision" :profile="profile" @settings="settings?.open()" />
    <ModelSettings ref="settings" :current="profile" @saved="onSaved" />
  </div>
</template>
