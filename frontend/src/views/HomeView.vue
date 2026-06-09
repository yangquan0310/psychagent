<script setup lang="ts">
// 简易首页 —— v0.3.0 占位
// 真实首页（项目列表、实验列表）后续由 frontend-project / frontend-extra-ui 等任务补
import { onMounted, ref } from 'vue'
import { loadToken, me, type UserPublic } from '../api/runtime'

const token = ref<string | null>(null)
const meUser = ref<UserPublic | null>(null)
const meError = ref<string>('')

onMounted(async () => {
  token.value = loadToken()
  if (!token.value) return
  try {
    const r = await me()
    meUser.value = r.user
  } catch (err) {
    meError.value = err instanceof Error ? err.message : String(err)
  }
})
</script>

<template>
  <main class="home">
    <h1>experiment-app · 前端</h1>
    <p class="lead">v0.3.0+ Runtime 阶段。</p>

    <section class="card">
      <h2>Runtime 测试入口</h2>
      <p>
        打开 <code>/runs/new?project=&lt;UUID&gt;&amp;app_version=&lt;UUID&gt;</code>
        即可进入 iframe 沙箱 participant 视图。
      </p>
      <p>
        也可以带 <code>&amp;program=&lt;urlencoded-js&gt;</code> 现场 inline
        program.js 字符串（dev 调试用）。
      </p>
    </section>

    <section class="card">
      <h2>当前登录</h2>
      <p v-if="!token">
        未登录。<a href="/login">前往登录</a>
      </p>
      <p v-else-if="meUser">
        已登录：<code>{{ meUser.email }}</code>（id: <code>{{ meUser.id }}</code>）
      </p>
      <p v-else-if="meError" class="error">登录态已失效：{{ meError }}。请重新<a href="/login">登录</a>。</p>
    </section>

    <section class="card">
      <h2>v0.2.0 旧 demo</h2>
      <p>4 步 intro → experiments → responding → done 仍保留在 <a href="/v2-demo">/v2-demo</a>。</p>
    </section>
  </main>
</template>

<style scoped>
.home {
  max-width: 720px;
  margin: 3rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
}
h1 { font-size: 1.6rem; margin-bottom: 0.5rem; }
.lead { color: #6e7681; margin-bottom: 1.5rem; }
.card {
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 8px;
  padding: 1.25rem;
  margin: 1rem 0;
}
.card h2 { font-size: 1.1rem; margin: 0 0 0.5rem; }
.card code { background: #f6f8fa; padding: 0.1rem 0.3rem; border-radius: 3px; }
.card a { color: #2563eb; }
.error { color: #cf222e; }
</style>
