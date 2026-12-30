<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowUp, CornerDownLeft, Expand, LoaderCircle, X } from '@lucide/vue'
import { localCommand } from '../../shared/command'
import type { ModelProfile } from '../../shared/types'
import { taskHint } from './taskHint'
import CursorArt from './CursorArt.vue'

const api = window.quick!
const input = ref<HTMLInputElement>()
const text = ref('')
const profile = ref<ModelProfile | null>(null)
const error = ref('')
const status = ref('')
const busy = ref(false)
const loading = ref(false)
const recent = ref<string[]>([])
let draft = ''
let position = -1
const local = computed(() => localCommand(text.value))
const needsModel = computed(() => !!text.value.trim() && !local.value)
const hint = computed(() => {
  if (error.value) return error.value
  if (busy.value) return status.value || '正在执行…'
  if (!text.value.trim())
    return recent.value.length ? '↑ ↓ 最近任务 · Enter 执行' : '输入指令，按 Enter 执行'
  if (needsModel.value && loading.value) return '正在读取模型设置…'
  return taskHint(local.value, profile.value)
})
let version = 0
api.onHide(() => {
  input.value?.blur()
  version++
  recent.value = []
  text.value = draft = error.value = status.value = ''
  profile.value = null
})
api.onShow(async (items) => {
  recent.value = items
  position = -1
  const id = ++version
  profile.value = null
  loading.value = true
  await nextTick()
  input.value?.focus()
  try {
    const saved = await api.loadProfile()
    if (id === version) profile.value = saved
  } catch {
    if (id === version) error.value = '读取模型设置失败，仍可使用本地指令。'
  } finally {
    if (id === version) loading.value = false
  }
})
api.onTaskProgress((value) => {
  status.value = value
})
async function submit() {
  const goal = text.value.trim()
  if (!goal || busy.value) return
  if (needsModel.value) {
    if (loading.value) return
    if (!profile.value) return api.openMain(goal, true)
  }
  error.value = status.value = ''
  busy.value = true
  const id = version
  try {
    const result = await api.runTask(goal, profile.value ? { ...profile.value } : null)
    if (id === version && 'error' in result) error.value = result.error
  } catch {
    error.value = '执行失败，请在主界面重试。'
  } finally {
    busy.value = false
    input.value?.focus()
  }
}
function edited() {
  position = -1
  error.value = ''
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return
  if (
    !busy.value &&
    event.target === input.value &&
    recent.value.length &&
    (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    event.preventDefault()
    if (position === -1) draft = text.value
    position = Math.max(
      -1,
      Math.min(recent.value.length - 1, position + (event.key === 'ArrowUp' ? 1 : -1)),
    )
    text.value = position === -1 ? draft : recent.value[position]
    error.value = ''
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    api.dismiss()
  }
  if (
    event.key === 'Enter' &&
    event.target === input.value &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.metaKey
  ) {
    event.preventDefault()
    void submit()
  }
}
</script>
<template>
  <div class="quick" @keydown="keydown">
    <div class="entry">
      <CursorArt small />
      <input
        ref="input"
        v-model="text"
        :readonly="busy"
        @input="edited"
        placeholder="搜索、打开应用或文件夹…"
        aria-label="快速输入"
        maxlength="3000"
        autocomplete="off"
        spellcheck="false"
      />
      <button
        v-if="busy"
        class="icon"
        title="取消任务"
        aria-label="取消任务"
        @click="api.dismiss()"
      >
        <X :size="18" />
      </button>
      <button
        v-else
        class="primary"
        :disabled="!text.trim() || (needsModel && loading)"
        @click="submit"
      >
        {{ needsModel ? (profile ? '发送指令' : '配置模型') : '执行'
        }}<ArrowUp v-if="needsModel" :size="15" /><CornerDownLeft v-else :size="15" />
      </button>
    </div>
    <div class="bar">
      <LoaderCircle v-if="busy" class="animate-spin" :size="14" />
      <span :title="hint" :class="{ problem: error }" role="status">{{ hint }}</span>
      <button :disabled="busy" title="在主界面继续编辑" @click="api.openMain(text, false)">
        <Expand :size="13" />主界面
      </button>
      <kbd>Esc {{ busy ? '取消' : '收起' }}</kbd>
    </div>
  </div>
</template>
<style scoped>
.quick {
  height: 100dvh;
  border: 1px solid #dcddeb;
  user-select: none;
  background: white;
}
.entry,
.bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 19px;
}
.entry {
  height: 72px;
}
.entry > svg,
.bar > svg {
  flex: none;
}
input {
  flex: 1;
  min-width: 0;
  font-size: 19px;
  outline: none;
  line-height: 1.6;
}
input::placeholder {
  color: #999eae;
}
.primary {
  padding: 9px 13px;
}
.bar {
  height: 42px;
  border-top: 1px solid var(--line);
  color: #676d85;
  background: #f9f9fd;
  font-size: 12px;
  gap: 10px;
}
.bar span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar .problem {
  color: #ab470b;
  user-select: text;
}
.bar button {
  gap: 5px;
  padding: 4px 6px;
}
kbd {
  font: inherit;
  border-left: 1px solid #dbdfed;
  padding-left: 14px;
}
</style>
