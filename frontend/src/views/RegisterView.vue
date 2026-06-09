<script setup lang="ts">
/**
 * 注册页
 *  - 邮箱 + 密码（≥ 8 字符）+ 可选显示名
 *  - 后端 409 (email 已注册) / 400 (字段不合规) 显式提示
 */

import { ref } from 'vue'
import { useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()

const email = ref<string>('')
const password = ref<string>('')
const displayName = ref<string>('')
const submitting = ref<boolean>(false)
const errorMessage = ref<string>('')

async function onSubmit(): Promise<void> {
  errorMessage.value = ''
  const trimmedEmail = email.value.trim()
  if (!trimmedEmail) {
    errorMessage.value = '请输入邮箱'
    return
  }
  if (password.value.length < 8) {
    errorMessage.value = '密码至少 8 字符'
    return
  }
  submitting.value = true
  try {
    await auth.doRegister({
      email: trimmedEmail,
      password: password.value,
      display_name: displayName.value.trim() || null,
    })
    void router.push('/projects')
  } catch (err) {
    if (err instanceof ApiError) {
      const body = err.body as { message?: string } | null
      errorMessage.value = body?.message ?? err.message
      if (err.status === 409) {
        errorMessage.value = `${body?.message ?? '邮箱已注册'} —— 请直接登录`
      }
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
    <h1>注册</h1>
    <p class="lead">创建一个研究者账号。邮箱仅用于登录与找回，不会向被试展示。</p>

    <form @submit.prevent="onSubmit">
      <label for="reg-email">邮箱</label>
      <input
        id="reg-email"
        v-model="email"
        type="email"
        autocomplete="email"
        :disabled="submitting"
        required
      />

      <label for="reg-pw">密码（≥ 8 字符）</label>
      <input
        id="reg-pw"
        v-model="password"
        type="password"
        autocomplete="new-password"
        :disabled="submitting"
        minlength="8"
        required
      />

      <label for="reg-name">显示名（可选）</label>
      <input
        id="reg-name"
        v-model="displayName"
        type="text"
        autocomplete="nickname"
        :disabled="submitting"
        maxlength="64"
      />

      <button type="submit" :disabled="submitting">
        {{ submitting ? '注册中…' : '注册' }}
      </button>
    </form>

    <p class="alt-link">
      已有账号？<RouterLink to="/login">登录</RouterLink>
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
input {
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
