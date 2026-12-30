<script setup lang="ts">
import AgentPanel from './AgentPanel.vue'
import { ref, computed } from 'vue'
import {
  ScanLine,
  X,
  Monitor,
  RefreshCw,
  Search,
  ArrowUpRight,
  ShieldCheck,
  LoaderCircle,
  Undo2,
  Maximize2,
} from '@lucide/vue'
import type { WindowChoice, ModelProfile } from '../../shared/types'
import { endpoints } from '../../shared/protocol'
import { BlackFrameError, captureWindow, pastedFrame } from './frame'

const props = defineProps<{ profile: ModelProfile | null }>()
const emit = defineEmits<{ settings: [] }>()
const desktop = Boolean(window.byocursor)
const modal = ref<HTMLDialogElement>()
const zoom = ref<HTMLDialogElement>()
const choices = ref<WindowChoice[]>([])
const search = ref('')
const filtered = computed(() =>
  choices.value.filter((w) => w.title.toLowerCase().includes(search.value.toLowerCase().trim())),
)
const agent = ref(false)
const selected = ref<WindowChoice>()
const frame = ref('')
const title = ref('')
const pending = ref<'list' | 'frame' | 'send' | null>(null)
const error = ref('')
const prompt = ref('')
const answer = ref('')
const reply = ref<HTMLElement>()
let capture: AbortController | undefined
let version = 0
function reset() {
  selected.value = undefined
  capture?.abort()
  capture = undefined
  version++
  choices.value = []
  pending.value = null
  search.value = frame.value = title.value = answer.value = error.value = ''
}
function open(question: string, control = false) {
  agent.value = control
  prompt.value = question.trim() || '请概括这个窗口的内容，并指出需要我注意的地方。'
  modal.value?.showModal()
  // The selected window button loses focus when its list is replaced by a spinner.
  window.addEventListener('paste', paste)
  void refresh()
}
defineExpose({ open })
async function refresh() {
  reset()
  if (!desktop) return
  const id = version
  pending.value = 'list'
  try {
    const windows = await window.byocursor.listWindows()
    if (id === version) choices.value = windows
  } catch {
    if (id === version) error.value = '无法读取窗口列表，请重新刷新。'
  } finally {
    if (id === version) pending.value = null
  }
}
function paste(event: ClipboardEvent) {
  if (agent.value || !desktop || frame.value || pending.value || !modal.value?.open) return
  const file = event.clipboardData?.files[0]
  if (!file?.type.startsWith('image/')) return
  event.preventDefault()
  void preview(file)
}
async function preview(item: WindowChoice | File) {
  if (pending.value) return
  const id = version
  pending.value = 'frame'
  error.value = ''
  try {
    capture = new AbortController()
    const jpeg =
      item instanceof File
        ? await pastedFrame(item)
        : await captureWindow(item.ticket, capture.signal)
    if (id !== version) return
    title.value = item instanceof File ? '手动粘贴的截图' : item.title
    frame.value = jpeg
    choices.value = []
  } catch (err) {
    if (id === version) {
      if (item instanceof File) {
        error.value =
          err instanceof BlackFrameError
            ? '粘贴的图片接近全黑，请检查后重新截图。'
            : '无法读取图片，请粘贴不超过 16 MB 的 PNG 或 JPEG。'
      } else {
        choices.value = []
        error.value =
          err instanceof BlackFrameError
            ? '连续截到黑屏，未发送。请恢复目标窗口后刷新重试，或按 Win + Shift + S 截图，回到这里按 Ctrl + V 粘贴。'
            : '未取得画面。请恢复目标窗口，确认标题未变化，再刷新列表重试。'
      }
    }
  } finally {
    if (id === version) pending.value = null
  }
}
async function ask() {
  if (!desktop || pending.value || !props.profile || !frame.value || !prompt.value.trim()) return
  pending.value = 'send'
  answer.value = error.value = ''
  try {
    const result = await window.byocursor.askImage({
      protocol: props.profile.protocol,
      auth: props.profile.auth,
      baseUrl: props.profile.baseUrl,
      model: props.profile.model,
      image: frame.value,
      prompt: prompt.value.trim(),
    })
    if ('error' in result) error.value = result.error
    else {
      answer.value = result.answer
      requestAnimationFrame(() => reply.value?.scrollIntoView({ block: 'nearest' }))
    }
  } catch {
    error.value = '请求未完成，请检查桌面应用和模型服务。'
  } finally {
    pending.value = null
  }
}
function cancel() {
  void window.byocursor.cancelRequest()
}
function settings() {
  emit('settings')
}
function close() {
  window.removeEventListener('paste', paste)
  reset()
  prompt.value = ''
}
</script>
<template>
  <dialog
    class="vision"
    ref="modal"
    aria-labelledby="vision-title"
    @close="close"
    @cancel="pending === 'send' && $event.preventDefault()"
  >
    <div class="top">
      <div class="symbol"><ScanLine :size="19" /></div>
      <h2 id="vision-title">
        {{ selected ? 'AI 操控 · 逐步确认' : frame ? '检查截图与问题' : '选择一个窗口' }}
      </h2>
      <button
        class="icon ml-auto"
        :disabled="pending === 'send'"
        :aria-label="agent ? '停止并关闭' : '关闭截图问答'"
        @click="modal?.close()"
      >
        <X :size="18" />
      </button>
    </div>
    <AgentPanel
      v-if="selected"
      :choice="selected"
      :profile="profile"
      :goal="prompt"
      @settings="settings"
      @reset="refresh"
      @close="modal?.close()"
    />
    <template v-else-if="!frame">
      <p v-if="!desktop" class="offline">请在 Windows 桌面版选择窗口。网页预览不会读取本机窗口。</p>
      <template v-else>
        <p v-if="agent" class="hint">
          先读取所选窗口的按钮，不截图。AI 建议的每次点击都需要你确认。
        </p>
        <p v-else class="hint">点选窗口，或按 Ctrl + V 粘贴截图。仅在本地预览，不会自动上传。</p>
        <div class="toolbar">
          <label class="filter"
            ><Search :size="16" /><input
              v-model="search"
              aria-label="搜索窗口"
              placeholder="搜索窗口标题"
          /></label>
          <button class="sub" :disabled="!!pending" @click="refresh">
            <RefreshCw :size="15" />刷新
          </button>
        </div>
        <div class="windows">
          <p v-if="pending" role="status">
            <LoaderCircle class="animate-spin" :size="17" />{{
              pending === 'frame' ? '正在检查画面…' : '正在读取窗口列表…'
            }}
          </p>
          <p v-else-if="!filtered.length && !error">
            {{ search ? '没有匹配的窗口' : '请先打开一个应用，再刷新列表。' }}
          </p>
          <button
            v-else
            v-for="item in filtered"
            :key="item.ticket"
            @click="agent ? (selected = item) : preview(item)"
          >
            <Monitor :size="16" /><span class="truncate">{{ item.title }}</span
            ><ArrowUpRight class="ml-auto" :size="15" />
          </button>
        </div>
      </template>
    </template>
    <template v-else>
      <div class="toolbar">
        <span class="truncate">{{ title }}</span
        ><button class="sub ml-auto" :disabled="!!pending" @click="refresh">
          <Undo2 :size="14" />重新选择
        </button>
      </div>
      <button class="shot" title="放大检查截图" @click="zoom?.showModal()">
        <img alt="即将发送的截图" :src="frame" /><Maximize2 :size="18" />
      </button>
      <label class="question"
        >向模型提问<textarea
          v-model="prompt"
          maxlength="3000"
          :disabled="!!pending"
          @input="answer = error = ''"
        />
      </label>
      <div v-if="profile" class="destination">
        <ShieldCheck :size="16" />
        <div>
          仅发送上图和问题至 <bdi>{{ endpoints(profile.baseUrl, profile).generate }}</bdi
          ><br />模型：<bdi>{{ profile.model }}</bdi> · 服务可能计费，请先检查隐私。
        </div>
      </div>
      <div v-else class="destination">请先保存一个支持图片输入的模型。</div>
      <div class="actions">
        <button v-if="pending === 'send'" class="sub" @click="cancel">取消请求</button>
        <button v-else class="sub" @click="settings">模型设置</button>
        <button class="primary" :disabled="!!pending || !profile || !prompt.trim()" @click="ask">
          <LoaderCircle v-if="pending" class="animate-spin" :size="16" />{{
            pending ? '等待回复…' : '发送前确认'
          }}<ArrowUpRight v-if="!pending" :size="15" />
        </button>
      </div>
      <section v-if="answer" ref="reply" aria-live="polite">
        <h3>模型回答</h3>
        <div>{{ answer }}</div>
      </section>
      <dialog ref="zoom" class="zoom" aria-label="截图放大预览">
        <button class="sub" @click="zoom?.close()">返回预览</button
        ><img :src="frame" alt="放大截图" />
      </dialog>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </dialog>
</template>
<style scoped>
.vision {
  width: min(640px, 93vw);
  max-height: 92vh;
  overscroll-behavior: contain;
}
.top,
.toolbar,
.filter,
.actions,
.destination,
.windows p {
  display: flex;
  align-items: center;
  gap: 10px;
}
.symbol {
  background: #eef0ff;
  color: var(--accent);
  border-radius: 10px;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
}
h2 {
  font-size: 18px;
  font-weight: 600;
}
.hint,
.offline {
  font-size: 13px;
  color: var(--muted);
  margin: 12px 0 18px;
}
.offline {
  padding: 26px 8px;
  text-align: center;
}
.toolbar {
  margin: 12px 0;
  font-size: 13px;
}
.filter {
  flex: 1;
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 8px 12px;
}
.filter input {
  flex: 1;
  outline: none;
  color: #252536;
}
.filter:focus-within {
  border-color: var(--accent);
}
.sub {
  font-size: 13px;
  padding: 8px 12px;
  background: #f3f4fa;
  flex-shrink: 0;
  color: #494e65;
}
.windows {
  max-height: 43vh;
  overflow: auto;
}
.windows button {
  width: 100%;
  padding: 12px;
  color: #42465a;
  text-align: left;
}
.windows button svg {
  color: var(--accent);
}
.windows p {
  justify-content: center;
  color: var(--muted);
  margin: 36px 0;
}
.shot {
  width: 100%;
  position: relative;
  background: #f5f6fa;
  justify-content: center;
  overflow: hidden;
  cursor: zoom-in;
  border: 1px solid var(--line);
}
.shot img {
  max-height: 29vh;
  object-fit: contain;
}
.shot svg {
  position: absolute;
  right: 10px;
  bottom: 10px;
  background: white;
  border-radius: 6px;
  padding: 5px;
  width: 27px;
  height: 27px;
}
.question {
  display: block;
  font-size: 13px;
  font-weight: 500;
  margin: 14px 0 10px;
}
.question textarea {
  font-weight: 400;
  display: block;
  border: 1px solid var(--line);
  border-radius: 10px;
  margin-top: 6px;
  padding: 8px 12px;
  font-size: 14px;
  height: 72px;
  resize: vertical;
  user-select: text;
}
.question textarea:focus {
  border-color: var(--accent);
}
.destination {
  font-size: 12px;
  color: #656a7f;
  overflow-wrap: anywhere;
}
.destination svg {
  flex: none;
  color: #28826b;
}
.actions {
  justify-content: flex-end;
  margin-top: 14px;
}
section {
  padding: 16px;
  border-radius: 12px;
  background: #f6f7fc;
  margin-top: 16px;
  user-select: text;
  overflow-wrap: anywhere;
}
section div {
  white-space: pre-wrap;
}
h3 {
  font-weight: 600;
  margin-bottom: 6px;
}
p[role='alert'] {
  color: #a34a14;
  margin-top: 12px;
  font-size: 13px;
}
.zoom {
  width: 96vw;
  max-width: 96vw;
  max-height: 94vh;
  padding: 12px;
}
.zoom button {
  position: sticky;
  top: 0;
  margin-bottom: 8px;
}
.zoom img {
  max-width: none;
  margin: auto;
}
</style>
