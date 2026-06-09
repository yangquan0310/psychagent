<script setup lang="ts">
/**
 * 登录页
 *  - 邮箱 + 密码
 *  - 错误用红色 banner 显示
 *  - 成功 → 跳到 ?next= 或 /projects
 */

import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const email = ref<string>('')
const password = ref<string>('')
const submitting = ref<boolean>(false)
const errorMessage = ref<string>('')

async function onSubmit(): Promise<void> {
  errorMessage.value = ''
  const trimmedEmail = email.value.trim()
  if (!trimmedEmail || !password.value) {
    errorMessage.value = '请输入邮箱和密码'
    return
  }
  submitting.value = true
  try {
    await auth.doLogin({ email: trimmedEmail, password: password.value })
    const next = typeof route.query.next === 'string' ? route.query.next : '/projects'
    void router.push(next)
  } catch (err) {
    if (err instanceof ApiError) {
      // 后端统一 401 'invalid email or password'，原文透传
      errorMessage.value =
        (err.body as { message?: string } | null)?.message ?? err.message
    } else {
      errorMessage.value = `未知错误：${(err as Error).message}`
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="auth">
    <h1>登录</h1>
    <p class="lead">使用注册时的邮箱和密码登录，开始 AI 协作。</p>

    <form @submit.prevent="onSubmit">
      <label for="login-email">邮箱</label>
      <input
        id="login-email"
        v-model="email"
        type="email"
        autocomplete="email"
        :disabled="submitting"
        required
      />

      <label for="login-pw">密码</label>
      <input
        id="login-pw"
        v-model="password"
        type="password"
        autocomplete="current-password"
        :disabled="submitting"
        required
      />

      <button type="submit" :disabled="submitting">
        {{ submitting ? '登录中…' : '登录' }}
      </button>
    </form>

    <p class="alt-link">
      还没有账号？<RouterLink to="/register">注册</RouterLink>
    </p>

    <div v-if="errorMessage" class="banner banner-error" role="alert">
      {{ errorMessage }}
    </div>
  </section>
</template>

<style scoped>
.auth {
  max-width: 420px;
  margin: 4rem auto;
  padding: 0 1.5rem;
  color: #1a1a1a;
}
h1 {
  font-size: 1.6rem;
  margin-bottom: 0.5rem;
}
.lead {
  color: #64748b;
  margin-bottom: 1.5rem;
}
form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
label {
  font-weight: 500;
}
input[type="email"],
input[type="password"] {
  padding: 0.6rem 0.75rem;
  font-size: 1rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-family: inherit;
}
input:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 3px rgba(37, 99, 235, 0.15);
}
button {
  padding: 0.7rem 1rem;
  font-size: 1rem;
  font-weight: 500;
  border: none;
  border-radius: 6px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
  margin-top: 0.5rem;
}
button:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.alt-link {
  margin-top: 1rem;
  color: #475569;
}
.alt-link a {
  color: #2563eb;
}
.banner {
  margin-top: 1rem;
  padding: 0.75rem 1rem;
  border-radius: 6px;
}
.banner-error {
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #991b1b;
}
</style>
