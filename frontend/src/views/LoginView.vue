<script setup lang="ts">
/**
 * 登录页 —— 表单 + 错误区分（400/401/0）
 *  - 使用 design system Input/Button/Alert 组件
 *  - 调用 auth.doLogin()（hermes-chat 重写后的方法）
 *  - 错误按 status 分流：401 邮箱/密码错、400 参数错、0 网络错、其他透传
 */

import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { ApiError } from '@/lib/apiClient'
import Input from '@/components/ui/Input.vue'
import Button from '@/components/ui/Button.vue'
import Alert from '@/components/ui/Alert.vue'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const email = ref<string>('')
const password = ref<string>('')
const emailError = ref<string>('')
const passwordError = ref<string>('')
const formError = ref<string>('')

const submitting = computed(() => auth.initializing)
const redirectTo = computed<string>(() => {
  const r = route.query['redirect'] ?? route.query['next']
  return typeof r === 'string' ? r : '/projects'
})

function validate(): boolean {
  let ok = true
  emailError.value = ''
  passwordError.value = ''
  formError.value = ''

  if (!email.value.trim()) {
    emailError.value = '请输入邮箱'
    ok = false
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    emailError.value = '邮箱格式不正确'
    ok = false
  }
  if (!password.value) {
    passwordError.value = '请输入密码'
    ok = false
  }
  return ok
}

async function onSubmit() {
  if (!validate()) return
  try {
    await auth.doLogin({ email: email.value.trim(), password: password.value })
    void router.push(redirectTo.value)
  } catch (e) {
    if (e instanceof ApiError) {
      const body = e.body as { message?: string } | null
      if (e.status === 401) {
        formError.value = body?.message ?? '邮箱或密码错误'
      } else if (e.status === 400) {
        formError.value = body?.message ?? '请求参数不合法'
      } else if (e.status === 0) {
        formError.value = '无法连接到后端，请检查网络'
      } else {
        formError.value = body?.message ?? e.message
      }
    } else {
      formError.value = `未知错误：${(e as Error).message}`
    }
  }
}
</script>

<template>
  <div class="auth-shell">
    <div class="auth-card">
      <header class="auth-head">
        <div class="auth-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" fill="none">
            <defs>
              <linearGradient id="authBrandGrad" x1="0" y1="0" x2="32" y2="32">
                <stop offset="0%" stop-color="#6366f1" />
                <stop offset="100%" stop-color="#22d3ee" />
              </linearGradient>
            </defs>
            <circle cx="16" cy="16" r="13" stroke="url(#authBrandGrad)" stroke-width="2" />
            <path
              d="M10 16 L14 20 L22 12"
              stroke="url(#authBrandGrad)"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              fill="none"
            />
          </svg>
        </div>
        <h2 class="auth-title">登录</h2>
        <p class="auth-sub">使用注册时的邮箱与密码进入工作台</p>
      </header>

      <form class="form" @submit.prevent="onSubmit" novalidate>
        <Alert v-if="formError" variant="danger" :title="formError" />

        <div class="cols">
          <div class="col">
            <span class="col-num">01</span>
            <Input
              id="login-email"
              v-model="email"
              label="邮箱"
              type="email"
              placeholder="you@example.com"
              autocomplete="email"
              :error="emailError"
              :disabled="submitting"
              required
              autofocus
            />
          </div>

          <div class="col">
            <span class="col-num">02</span>
            <Input
              id="login-password"
              v-model="password"
              label="密码"
              type="password"
              placeholder="至少 8 位"
              autocomplete="current-password"
              :error="passwordError"
              :disabled="submitting"
              required
            />
          </div>

          <div class="col col-action">
            <span class="col-num">03</span>
            <Button type="submit" variant="primary" :loading="submitting" block>
              登录
            </Button>
          </div>
        </div>

        <div class="form-foot">
          还没有账号？
          <RouterLink to="/register">立即注册</RouterLink>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
/* ===== 外层全屏居中 ===== */
.auth-shell {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-6) var(--space-4);
  background: var(--bg-0);
  background-image: var(--grid-line), var(--grad-mesh);
  background-size: var(--grid-line-size), 100% 100%;
  background-attachment: fixed;
}

/* ===== 中间卡片窗口 ===== */
.auth-card {
  width: 100%;
  max-width: 480px;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding: var(--space-8) var(--space-8);
  background: var(--bg-glass);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-lg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  box-shadow: var(--shadow-lg), 0 0 0 1px rgba(99, 102, 241, 0.05);
  position: relative;
  overflow: hidden;
}
.auth-card::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(135deg, rgba(99, 102, 241, 0.08), transparent 40%, rgba(34, 211, 238, 0.05));
}

/* ===== 头部 ===== */
.auth-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  text-align: center;
  position: relative;
}
.auth-mark {
  width: 40px;
  height: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: var(--space-2);
  filter: drop-shadow(0 0 10px rgba(99, 102, 241, 0.4));
}
.auth-mark svg {
  width: 100%;
  height: 100%;
}
.auth-title {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  letter-spacing: 0.01em;
}
.auth-sub {
  color: var(--text-2);
  font-size: var(--fs-sm);
  margin-top: -2px;
}

/* ===== 表单 ===== */
.form {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  position: relative;
}

/* ===== 三栏布局 ===== */
.cols {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.col {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) 0;
  border-top: 1px dashed var(--border-1);
  position: relative;
}
.col:first-child {
  border-top: none;
  padding-top: 0;
}
.col-num {
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  color: var(--text-3);
  letter-spacing: 0.08em;
  padding-top: 8px;
  flex-shrink: 0;
  min-width: 24px;
}
.col :deep(.field) {
  flex: 1;
}
.col :deep(.field-label) {
  font-size: var(--fs-xs);
  color: var(--text-3);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  margin-bottom: var(--space-1);
}
.col-action {
  align-items: stretch;
}
.col-action :deep(.btn) {
  flex: 1;
}

.form-foot {
  text-align: center;
  color: var(--text-2);
  font-size: var(--fs-sm);
  position: relative;
}
</style>
