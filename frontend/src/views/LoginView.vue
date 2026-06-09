<script setup lang="ts">
// 登录页 —— 表单 + 错误区分（400/401）
import { ref, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { ApiError } from '../api/client'
import Input from '../components/ui/Input.vue'
import Button from '../components/ui/Button.vue'
import Alert from '../components/ui/Alert.vue'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const email = ref<string>('')
const password = ref<string>('')
const emailError = ref<string>('')
const passwordError = ref<string>('')
const formError = ref<string>('')

const submitting = computed(() => auth.loading)
const redirectTo = computed<string>(() => {
  const r = route.query['redirect']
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
    await auth.login(email.value.trim(), password.value)
    void router.push(redirectTo.value)
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 401) {
        formError.value = '邮箱或密码错误'
      } else if (e.status === 400) {
        formError.value = e.message || '请求参数不合法'
      } else if (e.status === 0) {
        formError.value = '无法连接到后端，请检查网络'
      } else {
        formError.value = e.message
      }
    } else {
      formError.value = `未知错误：${(e as Error).message}`
    }
  }
}
</script>

<template>
  <form class="form" @submit.prevent="onSubmit" novalidate>
    <h2 class="form-title">登录</h2>
    <p class="form-sub">使用注册时的邮箱与密码进入工作台</p>

    <Alert v-if="formError" variant="danger" :title="formError" />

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

    <Button type="submit" variant="primary" :loading="submitting" block>
      登录
    </Button>

    <div class="form-foot">
      还没有账号？
      <RouterLink to="/register">立即注册</RouterLink>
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
