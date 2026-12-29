<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LockKeyhole, X } from '@lucide/vue'
import {
  endpoints,
  normalizeBase,
  sameTarget,
  wireOptions,
  type Protocol,
  type Auth,
} from '../../shared/protocol'
import type { ModelProfile } from '../../shared/types'

const emit = defineEmits<{ saved: [profile: ModelProfile] }>()
const props = defineProps<{ current: ModelProfile | null }>()
const desktop = Boolean(window.byocursor)
const dialog = ref<HTMLDialogElement>()
const protocol = ref<Protocol>('chat')
const auth = ref<Auth>('bearer')
function setProtocol(next: Protocol) {
  if (next === protocol.value) return
  protocol.value = next
  auth.value = wireOptions(
    props.current?.protocol === next ? props.current : { protocol: next },
  ).auth
}
const base = ref('')
const model = ref('')
const apiKey = ref('')
const remove = ref(false)
const error = ref('')
const saving = ref(false)
const checking = ref<'list' | 'probe' | null>(null)
const busy = computed(() => saving.value || !!checking.value)
const models = ref<string[]>([])
const status = ref('')
watch([base, apiKey, model, remove, protocol, auth], () => {
  status.value = error.value = ''
})
watch([base, apiKey, remove, protocol, auth], () => {
  models.value = []
})
function values() {
  return {
    protocol: protocol.value,
    auth: auth.value,
    baseUrl: base.value,
    model: model.value,
    apiKey: apiKey.value,
    keepKey: keep.value,
  }
}
async function probe(kind: 'list' | 'probe') {
  if (!desktop || busy.value) return
  checking.value = kind
  status.value = error.value = ''
  if (kind === 'list') models.value = []
  try {
    const result = await window.byocursor.probe(kind, values())
    if ('error' in result) error.value = result.error
    else if ('models' in result) {
      models.value = result.models
      status.value = `已获取 ${models.value.length} 个模型，请在模型名称中选择或输入。`
    } else status.value = result.message
  } catch {
    error.value = '桌面服务不可用。'
  } finally {
    checking.value = null
  }
}
function cancel() {
  void window.byocursor.cancelRequest()
}
const normalized = computed(() => {
  try {
    return normalizeBase(base.value)
  } catch {
    return ''
  }
})
const same = computed(
  () =>
    !!props.current &&
    sameTarget(
      { baseUrl: normalized.value, protocol: protocol.value, auth: auth.value },
      props.current,
    ),
)
const target = computed(() => {
  if (!normalized.value) return ''
  try {
    return endpoints(normalized.value, { protocol: protocol.value }).generate
  } catch {
    return ''
  }
})
const keep = computed(() => !!props.current?.hasKey && same.value && !remove.value)
function open() {
  models.value = []
  status.value = ''
  base.value = props.current?.baseUrl ?? ''
  const options = wireOptions(props.current ?? {})
  protocol.value = options.protocol
  auth.value = options.auth
  model.value = props.current?.model ?? ''
  apiKey.value = error.value = ''
  remove.value = false
  dialog.value?.showModal()
}
defineExpose({ open })
function changeBase() {
  apiKey.value = ''
  remove.value = false
  error.value = ''
}
async function save() {
  if (busy.value || !desktop) return
  error.value = ''
  saving.value = true
  try {
    const result = await window.byocursor.saveProfile(values())
    if ('error' in result) {
      error.value = result.error
      return
    }
    emit('saved', result.profile)
    dialog.value?.close()
  } catch {
    error.value = '未连接到桌面进程，无法保存。'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    aria-labelledby="model-title"
    @close="apiKey = ''"
    @cancel="busy && $event.preventDefault()"
  >
    <form @submit.prevent="save">
      <div class="flex items-center justify-between">
        <h2 id="model-title" class="text-xl font-semibold">模型设置</h2>
        <button
          type="button"
          aria-label="关闭"
          class="icon"
          :disabled="busy"
          @click="dialog?.close()"
        >
          <X :size="18" />
        </button>
      </div>
      <p v-if="desktop">保存不联网。测试连接会发送一条短文本，可能计费。</p>
      <p v-else>网页仅供预览，请在桌面版中配置和保存密钥。</p>
      <fieldset :disabled="busy">
        <div class="caption" id="protocol-label">接口协议</div>
        <div class="protocol" role="group" aria-labelledby="protocol-label">
          <button type="button" :aria-pressed="protocol === 'chat'" @click="setProtocol('chat')">
            Chat Completions
          </button>
          <button
            type="button"
            :aria-pressed="protocol === 'messages'"
            @click="setProtocol('messages')"
          >
            Messages
          </button>
        </div>
        <label
          >API Base URL<input
            v-model="base"
            required
            type="url"
            :placeholder="
              protocol === 'messages' ? 'https://example.com/api' : 'https://example.com/v1'
            "
            maxlength="2048"
            spellcheck="false"
            @input="changeBase"
        /></label>
        <p v-if="target" class="endpoint">
          请求地址：<bdi>{{ target }}</bdi>
        </p>
        <p v-else-if="base.trim()" class="notice">
          {{
            normalized
              ? '请求路径与所选协议不匹配。'
              : '请使用 HTTPS 或本机 HTTP 地址，不含账号、查询参数或片段。'
          }}
        </p>
        <p v-else>远程服务仅支持 HTTPS，本机可用 HTTP。</p>
        <label
          >API Key（可选）<input
            v-model="apiKey"
            type="password"
            maxlength="8192"
            :placeholder="keep ? '已加密保存，留空保留原 Key' : '输入 API Key'"
            autocomplete="off"
            :disabled="remove || !desktop"
        /></label>
        <label v-if="current?.hasKey && same && !apiKey" class="flex items-center gap-2"
          ><input type="checkbox" v-model="remove" />保存时移除已存的 Key</label
        >
        <p v-if="current?.hasKey && !same" class="notice">
          地址、协议或认证已变化。原 Key 不会沿用，保存时将被替换或移除。
        </p>
        <p v-else-if="desktop" class="flex items-center gap-1">
          <LockKeyhole :size="13" />Key 由 Windows 加密后保存在本机。
        </p>
        <label for="model-id">模型名称</label>
        <div class="model-row">
          <input
            id="model-id"
            v-model="model"
            list="available-models"
            required
            maxlength="256"
            placeholder="输入模型 ID 或从列表选择"
            spellcheck="false"
          />
          <button
            v-if="desktop"
            class="test"
            type="button"
            :disabled="!target"
            @click="probe('list')"
          >
            {{ checking === 'list' ? '获取中…' : '获取模型' }}
          </button>
        </div>
        <datalist id="available-models">
          <option v-for="id in models" :key="id" :value="id" />
        </datalist>
        <details>
          <summary>高级设置</summary>
          <label
            >认证方式<select v-model="auth">
              <option value="bearer">Authorization: Bearer</option>
              <option value="x-api-key">x-api-key</option>
            </select></label
          >
        </details>
        <p role="status" v-if="status" class="success">{{ status }}</p>
        <div v-if="error" role="alert" class="notice">{{ error }}</div>
        <div class="flex justify-end gap-2 mt-6">
          <button
            v-if="desktop"
            class="test mr-auto"
            type="button"
            :disabled="!target || !model.trim()"
            @click="probe('probe')"
          >
            {{ checking === 'probe' ? '测试中…' : '测试连接' }}
          </button>
          <button type="button" class="px-4" @click="dialog?.close()">取消</button>
          <button class="primary" :disabled="!desktop || !model.trim() || !target">
            {{ saving ? '正在保存…' : '保存设置' }}
          </button>
        </div>
      </fieldset>
      <button v-if="checking" class="test mt-2" type="button" @click="cancel">取消请求</button>
    </form>
  </dialog>
</template>

<style scoped>
.caption {
  font-size: 13px;
  font-weight: 500;
  margin: 16px 0 6px;
}
.protocol {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 4px;
  border-radius: 11px;
  background: #f1f2f7;
  gap: 4px;
}
.protocol button {
  padding: 7px 5px;
  justify-content: center;
  color: #64697b;
  font-size: 13px;
  font-weight: 500;
}
.protocol button[aria-pressed='true'] {
  background: white;
  color: #434aba;
  box-shadow: 0 1px 4px #21245a1a;
  border-radius: 8px;
}
.endpoint {
  overflow-wrap: anywhere;
  user-select: text;
}
.model-row {
  display: flex;
  gap: 8px;
  align-items: stretch;
  margin-top: 6px;
}
.model-row input#model-id {
  min-width: 0;
  flex: 1;
  margin: 0;
}
details {
  margin-top: 15px;
  font-size: 12px;
  color: var(--muted);
}
summary {
  cursor: pointer;
  width: fit-content;
}
details label {
  margin-top: 8px;
  color: #40445a;
}
.test {
  padding: 7px 12px;
  font-size: 13px;
  background: #f1f2fb;
  color: #444ab6;
}
.test:disabled {
  opacity: 0.55;
}
.success {
  color: #207059;
}
p {
  font-size: 12px;
  color: var(--muted);
  margin-top: 6px;
}
label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  margin-top: 17px;
}
label.flex {
  display: flex;
  font-weight: 400;
  margin-top: 9px;
}
input:not([type='checkbox']),
select {
  display: block;
  width: 100%;
  border: 1px solid #dfe0e9;
  border-radius: 9px;
  padding: 9px 11px;
  margin-top: 6px;
  font-weight: 400;
  user-select: text;
}
input:focus,
select:focus {
  outline: 2px solid #b8bef9;
  outline-offset: 1px;
}
.notice {
  font-size: 13px;
  color: #a34a14;
  margin-top: 10px;
}
</style>
