<script setup lang="ts">
// 作答页 —— 显示实验 + textarea
// 提交后调 POST /api/v1/responses，loading 状态显示 "AI 正在生成反馈..."
// 收到 ai_text 后展示（<pre> 保留格式）
// 底部显示 "用时 Xms" + "再来一次" 按钮（重置到实验列表）
import { ref } from 'vue'
import {
  ApiError,
  createResponse,
  type CreateResponseResponse,
  type Experiment,
  type Subject,
} from '../api'

const props = defineProps<{
  subject: Subject
  experiment: Experiment
}>()

const emit = defineEmits<{
  (e: 'submitted', result: CreateResponseResponse): void
  (e: 'reset'): void
}>()

const content = ref<string>('')
const submitting = ref<boolean>(false)
const errorMessage = ref<string>('')

 async function onSubmit() {
 errorMessage.value = ''
 const text = content.value.trim()
 if (!text) {
 errorMessage.value = '请填写作答内容'
 return
 }
 submitting.value = true
 try {
 const result = await createResponse({
 anonymous_id: props.subject.anonymous_id,
 experiment_id: props.experiment.id,
 content: text,
 })
 emit('submitted', result)
 } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value = err.message
    } else {
      errorMessage.value = `提交失败：${(err as Error).message}`
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="respond">
 <header class="header">
 <h1>{{ experiment.name }}</h1>
 <p class="desc">{{ experiment.description }}</p>
 </header>

    <form @submit.prevent="onSubmit">
      <label for="response-content">您的作答</label>
      <textarea
        id="response-content"
        v-model="content"
        rows="10"
        :disabled="submitting"
        placeholder="请在此输入您的回答..."
      />

      <div class="actions">
        <button type="submit" :disabled="submitting || !content.trim()">
          {{ submitting ? 'AI 正在生成反馈...' : '提交' }}
        </button>
      </div>
    </form>

    <div v-if="submitting" class="banner banner-info" role="status">
      AI 正在生成反馈...
    </div>

    <div v-if="errorMessage" class="banner banner-error" role="alert">
      {{ errorMessage }}
    </div>
  </section>
</template>

<style scoped>
.respond {
  max-width: 720px;
  margin: 3rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
}
.header {
  margin-bottom: 1.5rem;
}
.header h1 {
  font-size: 1.5rem;
  margin: 0 0 0.4rem;
}
.desc {
  margin: 0;
  color: #555;
  line-height: 1.6;
}
form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
label {
  font-weight: 500;
}
textarea {
  padding: 0.75rem;
  font-size: 1rem;
  border: 1px solid #ccc;
  border-radius: 6px;
  font-family: inherit;
  line-height: 1.6;
  resize: vertical;
}
textarea:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
}
textarea:disabled {
  background: #f5f5f5;
  cursor: not-allowed;
}
.actions {
  display: flex;
  justify-content: flex-end;
}
button {
  padding: 0.7rem 1.5rem;
  font-size: 1rem;
  font-weight: 500;
  border: none;
  border-radius: 6px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
}
button:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
button:not(:disabled):hover {
  background: #1d4ed8;
}
.banner {
  margin-top: 1rem;
  padding: 0.75rem 1rem;
  border-radius: 6px;
}
.banner-info {
  background: #dbeafe;
  border: 1px solid #93c5fd;
  color: #1e3a8a;
}
.banner-error {
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #991b1b;
}
</style>