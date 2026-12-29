<script setup lang="ts">
import { ref, nextTick } from 'vue'
import { ArrowUpRight, Bookmark, Check, ChevronDown, Calculator, FilePenLine, History, PanelLeft, Plus, Settings2, ShieldCheck, SquarePen, TableProperties, X } from '@lucide/vue'
import CursorArt from './CursorArt.vue'

const examples = [
  { title: '计算器运算', icon: Calculator, text: '打开 Windows 计算器，计算 128 × 36，核对并告诉我结果。' },
  { title: '记事本草稿', icon: FilePenLine, text: '打开新的记事本，按「今日完成、问题、明日计划」整理一份工作日报模板，不要保存文件。' },
  { title: '订单录入', icon: TableProperties, text: '将订单截图中的订单编号、客户名称、商品和数量填写到登记表。缺失的字段留空，核对后停下，不要提交。' }
]
const collapsed = ref(false)
const input = ref<HTMLTextAreaElement>()
const settings = ref<HTMLDialogElement>()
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
  drafts.value = [value, ...drafts.value.filter(d => d !== value)]
  saved.value = true
}
</script>

<template>
  <div class="shell" :class="{ folded: collapsed }">
    <aside v-if="!collapsed">
      <div class="brand"><CursorArt small/>BYOCursor</div>
      <button class="new" @click="compose()"><Plus :size="17"/>新建任务</button>
      <div class="section"><History :size="14"/>本次草稿</div>
      <div class="drafts">
        <span v-if="!drafts.length" class="empty">还没有保存的草稿</span>
        <button v-for="draft in drafts" :key="draft" :title="draft" @click="compose(draft)">
          <SquarePen :size="15"/><span class="truncate">{{ draft }}</span>
        </button>
      </div>
      <button class="settings" @click="settings?.showModal()"><Settings2 :size="17"/>模型设置</button>
    </aside>
    <main>
      <header><button class="icon" :aria-label="collapsed ? '展开侧栏' : '收起侧栏'" @click="collapsed = !collapsed"><PanelLeft :size="17"/></button>
        <span v-if="collapsed">BYOCursor</span><span class="badge">预览版</span>
      </header>
      <div class="center">
        <div class="workspace">
          <CursorArt/>
          <h1>今天想让电脑做什么？</h1>
          <div class="composer">
            <textarea ref="input" v-model="text" aria-label="任务描述" maxlength="3000" placeholder="描述你的任务，或从下方示例开始…" @input="saved = false" @keydown.ctrl.enter.prevent="saveDraft"/>
            <div class="flex items-center justify-between gap-3">
              <button class="model" @click="settings?.showModal()"><span class="dot"></span><span class="truncate">配置模型</span><ChevronDown :size="14"/></button>
              <button class="primary" title="保存到本次会话 (Ctrl + Enter)" :disabled="!text.trim() || saved" @click="saveDraft">
                <component :is="saved ? Check : Bookmark" :size="15"/>{{ saved ? '已保存' : '保存草稿' }}
              </button>
            </div>
          </div>
          <div class="examples">
            <button v-for="item in examples" :key="item.title" @click="compose(item.text)">
              <span><component :is="item.icon" :size="17"/></span>{{ item.title }}<ArrowUpRight :size="14"/>
            </button>
          </div>
        </div>
      </div>
      <footer><ShieldCheck :size="15"/>草稿只在本次会话保留，不会截图或操作电脑</footer>
    </main>
    <dialog ref="settings"><button class="icon" aria-label="关闭" @click="settings?.close()"><X :size="17"/></button>模型设置尚未接入</dialog>
  </div>
</template>
