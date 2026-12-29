<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { LoaderCircle, MousePointerClick, ScanEye, ShieldCheck } from '@lucide/vue'
import { clickLimit, type Observation, type Plan } from '../../shared/agent'
import type { ModelProfile, WindowChoice } from '../../shared/types'
import { endpoints } from '../../shared/protocol'
const props = defineProps<{ choice: WindowChoice; goal: string; profile: ModelProfile | null }>()
const emit = defineEmits<{ settings: []; reset: []; close: [] }>()
const frame = ref<Observation>()
const plan = ref<Plan>()
const pending = ref('')
const error = ref('')
const ended = ref(false)
const zoom = ref<HTMLDialogElement>()
const target = computed(() => {
  const decision = plan.value?.decision
  return decision?.action === 'click'
    ? frame.value?.buttons.find((b) => b.id === decision.id)
    : undefined
})
const highlight = computed(() => {
  const b = target.value
  return (
    b && {
      left: `${b.x * 100}%`,
      top: `${b.y * 100}%`,
      width: `${b.width * 100}%`,
      height: `${b.height * 100}%`,
    }
  )
})
let disposed = false
onMounted(() => step('start'))
onBeforeUnmount(() => {
  disposed = true
  void window.byocursor.stopAgent()
})
async function step(kind: 'start' | 'plan' | 'click') {
  if (pending.value || ended.value) return
  pending.value = {
    start: '正在读取所选窗口…',
    plan: 'AI 正在判断下一步…',
    click: '正在核对按钮并获取新画面…',
  }[kind]
  error.value = ''
  const ticket = plan.value?.ticket
  plan.value = undefined
  try {
    const result =
      kind === 'start'
        ? await window.byocursor.startAgent(props.choice.ticket)
        : kind === 'plan'
          ? await window.byocursor.planAgent(props.goal)
          : await window.byocursor.applyAgent(ticket!)
    if (disposed) return
    if ('error' in result) {
      error.value = result.error
      ended.value = !!result.ended || kind === 'start'
    } else if ('decision' in result) {
      plan.value = result
      ended.value = result.decision.action !== 'click'
    } else frame.value = result
  } catch {
    error.value = '任务中断。请检查目标窗口，不会自动重试。'
    ended.value = true
  } finally {
    pending.value = ''
  }
}
</script>
<template>
  <div class="agent-panel">
    <div class="row meta">
      <b class="truncate">{{ choice.title }}</b
      ><span v-if="frame">已点击 {{ frame.history.length }} / {{ clickLimit }}</span>
    </div>
    <p class="goal">{{ goal }}</p>
    <template v-if="frame">
      <button class="picture" title="放大核对窗口" @click="zoom?.showModal()">
        <span class="canvas"
          ><img :src="frame.image" alt="选中窗口的本地截图" /><i
            v-if="highlight"
            :style="highlight"
          ></i
        ></span>
      </button>
      <dialog ref="zoom" class="large" @click="zoom?.close()">
        <button @click="zoom?.close()">返回预览</button>
        <span class="canvas"
          ><img :src="frame.image" alt="放大核对点击位置" /><i
            v-if="highlight"
            :style="highlight"
          ></i
        ></span>
      </dialog>
      <div v-if="frame.history.length" class="trail">已调用：{{ frame.history.join(' → ') }}</div>
      <section v-if="plan" aria-live="polite">
        <b>{{
          target
            ? `AI 建议点击「${target.label}」`
            : plan.decision.action === 'done'
              ? 'AI 判断任务已完成'
              : 'AI 建议停止'
        }}</b>
        <p>{{ plan.decision.reason }}</p>
      </section>
      <template v-if="!ended && !pending && !target">
        <details v-if="frame.buttons.length">
          <summary>可选按钮 · {{ frame.buttons.length }} 个（查看将发送的名称和位置）</summary>
          <div v-for="b in frame.buttons" :key="b.id">
            {{ b.id }}. {{ b.label }} · 中心位置 {{ Math.round((b.x + b.width / 2) * 100) }}%,
            {{ Math.round((b.y + b.height / 2) * 100) }}%
          </div>
        </details>
        <p v-else class="info">没有可调用的按钮。AI 只能检查画面并给出结论。</p>
        <p v-if="profile" class="info">
          <ShieldCheck :size="14" /> 将发送当前画面、目标、按钮和点击记录至
          <bdi>{{ endpoints(profile.baseUrl, profile).generate }}</bdi> · {{ profile.model }}
        </p>
        <p v-else class="info">配置支持图片输入的模型后，才能判断下一步。</p>
      </template>
      <p v-if="target" class="info">请核对高亮区域。确认后仅点击一次，再在本地截取新画面。</p>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="row actions">
      <button class="sub" @click="emit('close')">{{ ended ? '关闭' : '停止任务' }}</button>
      <span v-if="pending" role="status"
        ><LoaderCircle class="animate-spin" :size="15" />{{ pending }}</span
      >
      <button v-else-if="ended" class="sub" @click="emit('reset')">重新选窗</button>
      <button v-else-if="target" class="primary execute" @click="step('click')">
        <MousePointerClick :size="16" />核对并点击
      </button>
      <template v-else-if="frame">
        <button class="sub ml-auto" @click="emit('settings')">模型设置</button>
        <button class="primary plan" :disabled="!profile" @click="step('plan')">
          <ScanEye :size="16" />{{ frame.history.length ? '让 AI 核对结果' : '让 AI 判断下一步' }}
        </button>
      </template>
    </div>
  </div>
</template>
<style scoped>
.agent-panel {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.row,
[role='status'] {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
}
.meta {
  margin: 16px 0 6px;
  color: #535773;
}
.meta span {
  flex: none;
}
.goal {
  margin-bottom: 12px;
  max-height: 64px;
  overflow: auto;
  user-select: text;
}
.picture {
  width: 100%;
  justify-content: center;
  background: #f4f5f9;
  padding: 8px;
  cursor: zoom-in;
  border: 1px solid var(--line);
}
.canvas {
  position: relative;
  display: block;
  max-width: 100%;
  width: fit-content;
  margin: auto;
}
.picture img {
  max-height: 34vh;
  width: auto;
}
i {
  position: absolute;
  outline: 3px solid #f54b22;
  box-shadow: 0 0 0 5px #fff9;
  background: #ff7b2220;
  border-radius: 4px;
}
.large {
  width: 94vw;
  max-width: 94vw;
  max-height: 94vh;
  padding: 16px;
  cursor: zoom-out;
}
.large button {
  margin-bottom: 12px;
}
section {
  background: #f0f1ff;
  color: #383f91;
  padding: 12px 14px;
  border-radius: 12px;
  margin-top: 10px;
  user-select: text;
}
.info,
.trail,
details {
  color: #666b81;
  font-size: 12px;
  margin-top: 10px;
}
.info svg {
  display: inline;
  vertical-align: middle;
  color: #28826b;
}
details {
  max-height: 100px;
  overflow: auto;
  user-select: text;
}
summary {
  cursor: pointer;
}
.actions {
  margin-top: 16px;
}
.sub {
  padding: 8px 12px;
  background: #f2f3f8;
}
[role='alert'] {
  color: #a34a14;
  margin-top: 12px;
}
</style>
