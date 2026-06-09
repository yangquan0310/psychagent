<script setup lang="ts">
// 简单登录视图 —— 用邮箱密码登录（v0.3.0+ JWT）
//
// 设计：开发期够用；production 应该加 rate-limit / 2FA 等

import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError, login, register, saveToken, type UserPublic } from '../api/runtime'

const router = useRouter()
const route = useRoute()

const mode = ref<'login' | 'register'>('login')
const email = ref<string>('')
const password = ref<string>('')
const displayName = ref<string>('')
const submitting = ref<boolean>(false)
const errorMessage = ref<string>('')
const successUser = ref<UserPublic | null>(null)

const next = computed<string>(() => {
  const n = route.query.next
  if (typeof n === 'string' && n.length > 0 && n.startsWith('/')) return n
  return '/'
})

async function onSubmit() {
  errorMessage.value = ''
  if (!email.value.trim() || !password.value) {
    errorMessage.value = '请输入邮箱和密码'
    return
  }
  submitting.value = true
  try {
    const resp =
      mode.value === 'login'
        ? await login({ email: email.value.trim(), password: password.value })
        : await register({
            email: email.value.trim(),
            password: password.value,
            display_name: displayName.value.trim() || undefined,
          })
    saveToken(resp.token)
    successUser.value = resp.user
    // 跳转到 next
    await router.replace(next.value)
  } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value = err.message
    } else {
      errorMessage.value = (err as Error).message
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="login">
    <h1>{{ mode === 'login' ? '登录' : '注册' }}</h1>
    <p class="lead">
      登录后会拿到 Bearer JWT；后续业务调用（如创建 run）都需要它。
    </p>

    <form @submit.prevent="onSubmit">
      <label>
        邮箱
        <input
          v-model="email"
          type="email"
          autocomplete="email"
          required
          :disabled="submitting"
        />
      </label>
      <label>
        密码 <span class="muted">(≥ 8 字符)</span>
        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
          required
          minlength="8"
          :disabled="submitting"
        />
      </label>
      <label v-if="mode === 'register'">
        显示名（可选）
        <input v-model="displayName" type="text" :disabled="submitting" />
      </label>

      <button type="submit" :disabled="submitting">
        {{ submitting ? '提交中…' : mode === 'login' ? '登录' : '注册' }}
      </button>
    </form>

    <p v-if="errorMessage" class="banner banner-error" role="alert">
      {{ errorMessage }}
    </p>

    <p class="muted switch">
      <a v-if="mode === 'login'" @click.prevent="mode = 'register'" href="#">没有账号？注册</a>
      <a v-else @click.prevent="mode = 'login'" href="#">已有账号？登录</a>
    </p>

    <p v-if="successUser" class="muted">
      登录成功：{{ successUser.email }}，正在跳转…
    </p>
  </main>
</template>

<style scoped>
.login {
  max-width: 420px;
  margin: 4rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
}
h1 { font-size: 1.5rem; margin-bottom: 0.5rem; }
.lead { color: #6e7681; margin-bottom: 1.5rem; }
form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
label {
  display: flex;
  flex-direction: column;
  font-size: 0.9rem;
  font-weight: 500;
  gap: 0.25rem;
}
.muted { color: #6e7681; }
input[type='email'],
input[type='password'],
input[type='text'] {
  padding: 0.5rem 0.6rem;
  font-size: 0.95rem;
  border: 1px solid #d0d7de;
  border-radius: 6px;
  font-family: inherit;
}
input:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
}
button {
  margin-top: 0.5rem;
  padding: 0.6rem 1rem;
  font-size: 0.95rem;
  font-weight: 500;
  border: 0;
  border-radius: 6px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
}
button:disabled { background: #94a3b8; cursor: not-allowed; }
button:not(:disabled):hover { background: #1d4ed8; }
.banner {
  margin-top: 1rem;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
}
.banner-error {
  background: #ffebe9;
  border: 1px solid #ff8182;
  color: #cf222e;
}
.switch { margin-top: 1rem; }
.switch a {
  color: #2563eb;
  cursor: pointer;
  text-decoration: underline;
}
</style>
