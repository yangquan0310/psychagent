<script setup lang="ts">
/**
 * 注册页 —— 表单 + 错误区分（400/409/0）
 *  - 使用 design system Input/Button/Alert 组件
 *  - 调用 auth.doRegister()（hermes-chat 重写后的方法）
 *  - 错误按 status 分流：409 邮箱已注册、400 参数错、0 网络错、其他透传
 */

import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { ApiError } from '@/lib/apiClient'
import Input from '@/components/ui/Input.vue'
import Button from '@/components/ui/Button.vue'
import Alert from '@/components/ui/Alert.vue'

const auth = useAuthStore()
const router = useRouter()

const email = ref<string>('')
const displayName = ref<string>('')
const password = ref<string>('')
const passwordConfirm = ref<string>('')
const emailError = ref<string>('')
const passwordError = ref<string>('')
const passwordConfirmError = ref<string>('')
const formError = ref<string>('')

const submitting = computed(() => auth.initializing)

function validate(): boolean {
  let ok = true
  emailError.value = ''
  passwordError.value = ''
  passwordConfirmError.value = ''
  formError.value = ''

  const e = email.value.trim()
  if (!e) {
    emailError.value = '请输入邮箱'
    ok = false
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
    emailError.value = '邮箱格式不正确'
    ok = false
  }
  if (!password.value) {
    passwordError.value = '请输入密码'
    ok = false
  } else if (password.value.length < 8) {
    passwordError.value = '密码至少 8 位'
    ok = false
  }
  if (password.value !== passwordConfirm.value) {
    passwordConfirmError.value = '两次输入的密码不一致'
    ok = false
  }
  return ok
}

async function onSubmit() {
  if (!validate()) return
  try {
    const name = displayName.value.trim()
    await auth.doRegister({
      email: email.value.trim(),
      password: password.value,
      display_name: name || null,
    })
    void router.push('/projects')
  } catch (e) {
    if (e instanceof ApiError) {
      const body = e.body as { message?: string } | null
      if (e.status === 409) {
        formError.value = body?.message ?? '该邮箱已注册'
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
  <form class="form" @submit.prevent="onSubmit" novalidate>
    <h2 class="form-title">注册</h2>
    <p class="form-sub">创建账号开始管理你的心理学实验项目</p>

    <Alert v-if="formError" variant="danger" :title="formError" />

    <Input
      id="reg-email"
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
    <Input
      id="reg-display-name"
      v-model="displayName"
      label="昵称（可选）"
      type="text"
      placeholder="显示在 UI 上的称呼"
      autocomplete="nickname"
      :disabled="submitting"
    />
    <Input
      id="reg-password"
      v-model="password"
      label="密码"
      type="password"
      placeholder="至少 8 位"
      autocomplete="new-password"
      :error="passwordError"
      :disabled="submitting"
      required
    />
    <Input
      id="reg-password-confirm"
      v-model="passwordConfirm"
      label="确认密码"
      type="password"
      placeholder="再输入一次"
      autocomplete="new-password"
      :error="passwordConfirmError"
      :disabled="submitting"
      required
    />

    <Button type="submit" variant="primary" :loading="submitting" block>
      注册并登录
    </Button>

    <div class="form-foot">
      已有账号？
      <RouterLink to="/login">去登录</RouterLink>
    </div>
  </form>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.form-title {
  font-size: var(--fs-xl);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
}
.form-sub {
  color: var(--text-2);
  font-size: var(--fs-sm);
  margin-top: -8px;
}
.form-foot {
  text-align: center;
  color: var(--text-2);
  font-size: var(--fs-sm);
  margin-top: var(--space-2);
}
</style>
