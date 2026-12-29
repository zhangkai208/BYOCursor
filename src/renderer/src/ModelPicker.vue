<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Check, ChevronDown } from '@lucide/vue'

const model = defineModel<string>({ required: true })
const props = defineProps<{ models: string[] }>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const mode = ref<'closed' | 'all' | 'filter'>('closed')
const active = ref(-1)
const expanded = computed(() => mode.value !== 'closed' && props.models.length > 0)
const matches = computed(() => {
  const query = model.value.trim().toLowerCase()
  if (mode.value !== 'filter' || !query) return props.models
  return props.models.filter((id) => id.toLowerCase().includes(query))
})

function close() {
  mode.value = 'closed'
  active.value = -1
}
watch(() => props.models, close)

function highlight(index: number) {
  active.value = index
  nextTick(() => list.value?.children[index]?.scrollIntoView({ block: 'nearest' }))
}
function showAll() {
  if (!props.models.length) return
  input.value?.focus()
  mode.value = 'all'
  highlight(props.models.indexOf(model.value))
}
function filter() {
  if (!props.models.length) return
  mode.value = 'filter'
  active.value = -1
  if (list.value) list.value.scrollTop = 0
}
function choose(id: string) {
  model.value = id
  close()
}
function onKey(event: KeyboardEvent) {
  if (event.isComposing || !props.models.length) return
  const { key } = event
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault()
    if (!expanded.value) showAll()
    const count = matches.value.length
    if (!count) return
    const next = key === 'ArrowDown' ? active.value + 1 : active.value - 1
    highlight(next < 0 ? count - 1 : next % count)
  } else if (expanded.value && (key === 'Escape' || key === 'Enter')) {
    // Dismiss suggestions without closing or submitting the settings dialog.
    event.preventDefault()
    event.stopPropagation()
    if (key === 'Enter' && active.value >= 0) choose(matches.value[active.value])
    else close()
  }
}
</script>

<template>
  <div class="picker">
    <input
      id="model-id"
      ref="input"
      v-model="model"
      required
      maxlength="256"
      autocomplete="off"
      spellcheck="false"
      placeholder="输入模型 ID 或从列表选择"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="expanded"
      :aria-controls="expanded ? 'available-models' : undefined"
      :aria-activedescendant="active >= 0 ? `model-option-${active}` : undefined"
      @click="!expanded && showAll()"
      @input="filter"
      @keydown="onKey"
      @blur="close"
    />
    <button
      v-if="models.length"
      type="button"
      class="toggle"
      tabindex="-1"
      :aria-label="mode === 'all' ? '收起模型列表' : '显示全部模型'"
      :aria-expanded="expanded"
      @mousedown.prevent
      @click="mode === 'all' ? close() : showAll()"
    >
      <ChevronDown :size="16" />
    </button>
    <div
      v-if="expanded"
      id="available-models"
      ref="list"
      role="listbox"
      aria-label="可用模型"
      @mousedown.prevent
    >
      <div
        v-for="(id, index) in matches"
        :id="`model-option-${index}`"
        :key="id"
        role="option"
        :aria-selected="model === id"
        :class="{ active: index === active }"
        @click="choose(id)"
      >
        <bdi>{{ id }}</bdi
        ><Check v-if="model === id" :size="15" class="shrink-0" />
      </div>
      <div v-if="!matches.length" class="no-match" role="status">
        无匹配项，可直接使用输入的模型 ID
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: relative;
  flex: 1;
  min-width: 0;
}
input {
  display: block;
  width: 100%;
  padding: 9px 11px;
  border: 1px solid #dfe0e9;
  border-radius: 9px;
  user-select: text;
}
input:focus {
  outline: 2px solid #b8bef9;
  outline-offset: 1px;
}
input:has(+ .toggle) {
  padding-right: 38px;
}
.toggle {
  position: absolute;
  right: 4px;
  top: 4px;
  bottom: 4px;
  width: 31px;
  justify-content: center;
  color: #656981;
  border-radius: 6px;
}
.toggle[aria-expanded='true'] {
  color: var(--accent);
  background: #eef0ff;
}
.toggle[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
/* The model field sits just above the dialog footer. Keep the actions visible. */
[role='listbox'] {
  position: absolute;
  bottom: calc(100% + 7px);
  inset-inline: 0;
  z-index: 1;
  max-height: min(218px, 32vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px;
  background: white;
  border: 1px solid #dfe0e9;
  border-radius: 11px;
  box-shadow: 0 6px 24px #21245a1c;
  font-size: 13px;
  scrollbar-width: thin;
  scrollbar-color: #c9cddd transparent;
}
[role='option'],
.no-match {
  padding: 7px 9px;
  border-radius: 7px;
}
[role='option'] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
[role='option'][aria-selected='true'] {
  color: #434aba;
  font-weight: 500;
}
[role='option'].active,
[role='option']:hover {
  background: #eef0ff;
}
.no-match {
  color: var(--muted);
  font-size: 12px;
}
</style>
