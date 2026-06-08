<script setup lang="ts">
// 进入页 —— 输入被试匿名 ID → 开始
//调 POST /api/v1/subjects（按 anonymous_id upsert）
import { ref } from 'vue'
import { ApiError, createSubject, type Subject } from '../api'

const props = defineProps<{
 //父组件已经持有此 Subject 时不再创建（避免重复创建）
 initialSubject?: Subject | null
}>()

const emit = defineEmits<{
 (e: 'subject-created', subject: Subject): void
}>()

const anonymousId = ref<string>(props.initialSubject?.anonymous_id ?? '')
const submitting = ref<boolean>(false)
const errorMessage = ref<string>('')

async function onSubmit() {
 errorMessage.value = ''
 const id = anonymousId.value.trim()
 if (!id) {
 errorMessage.value = '请输入被试 ID'
 return
 }
 if (props.initialSubject) {
 //已有 subject，直接进入下一步
 emit('subject-created', props.initialSubject)
 return
 }
 submitting.value = true
 try {
 const subject = await createSubject(id)
 emit('subject-created', subject)
 } catch (err) {
 if (err instanceof ApiError) {
 errorMessage.value = err.message
 } else {
 errorMessage.value = `未知错误：${(err as Error).message}`
 }
 } finally {
 submitting.value = false
 }
}
</script>

<template>
 <section class="intro">
 <h1>欢迎参加心理学实验</h1>
 <p class="lead">请输入您的匿名 ID 开始。系统会为您创建一条匿名记录，不收集任何个人信息。</p>

 <form @submit.prevent="onSubmit">
 <label for="anonymous-id">匿名 ID</label>
 <input
 id="anonymous-id"
 v-model="anonymousId"
 type="text"
 placeholder="例如 P-001"
 :disabled="submitting"
 autocomplete="off"
 autofocus
 />

 <button type="submit" :disabled="submitting || !anonymousId.trim()">
 {{ submitting ? '创建中...' : '开始' }}
 </button>
 </form>

 <div v-if="errorMessage" class="banner banner-error" role="alert">
 {{ errorMessage }}
 </div>
 </section>
</template>

<style scoped>
.intro {
 max-width:480px;
 margin:4rem auto;
 padding:01.5rem;
 font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
 "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
 color:#1a1a1a;
}
h1 {
 font-size:1.6rem;
 margin-bottom:0.5rem;
}
.lead {
 color:#666;
 margin-bottom:1.5rem;
}
form {
 display:flex;
 flex-direction:column;
 gap:0.75rem;
}
label {
 font-weight:500;
}
input[type="text"] {
 padding:0.6rem0.75rem;
 font-size:1rem;
 border:1px solid #ccc;
 border-radius:6px;
 font-family:inherit;
}
input[type="text"]:focus {
 outline:none;
 border-color:#2563eb;
 box-shadow:003px rgba(37,99,235,0.15);
}
input[type="text"]:disabled {
 background:#f5f5f5;
 cursor:not-allowed;
}
button {
 padding:0.7rem1rem;
 font-size:1rem;
 font-weight:500;
 border:none;
 border-radius:6px;
 background:#2563eb;
 color:#fff;
 cursor:pointer;
}
button:disabled {
 background:#94a3b8;
 cursor:not-allowed;
}
button:not(:disabled):hover {
 background:#1d4ed8;
}
.banner {
 margin-top:1rem;
 padding:0.75rem1rem;
 border-radius:6px;
}
.banner-error {
 background:#fee2e2;
 border:1px solid #fca5a5;
 color:#991b1b;
}
</style>
