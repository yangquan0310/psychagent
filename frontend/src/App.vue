<script setup lang="ts">
// 最小占位首页 —— 验证 dev 容器 + Vite + HMR 链路
// 后续会换成：研究者的实验设计后台 / 被试的问卷作答页面
import { ref, onMounted } from 'vue'

const apiHealth = ref<string>('检测中...')

// dev 期直接调 backend（同主机不同端口）；prod 走 nginx 反代 /api/health
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000'

onMounted(async () => {
  try {
    const res = await fetch(`${apiBaseUrl}/health`)
    apiHealth.value = res.ok ? `后端 OK (${res.status})` : `后端异常 (${res.status})`
  } catch (err) {
    apiHealth.value = `后端不可达：${(err as Error).message}`
  }
})
</script>

<template>
  <main>
    <h1>心理学实验 / 问卷平台</h1>
    <p class="subtitle">基于 Nous Research Hermes Agent 二次开发</p>
    <section class="status">
      <h2>环境状态</h2>
      <ul>
        <li>前端：<strong>Vite + Vue 3</strong> — 本页面即证明 dev server 启动成功</li>
        <li>后端：<strong>{{ apiHealth }}</strong></li>
        <li>Hermes Agent：<strong>http://localhost:8642</strong>（独立容器，Nous Research 开源镜像）</li>
        <li>PostgreSQL：<strong>localhost:5432</strong></li>
        <li>Ollama：<strong>localhost:11434</strong></li>
      </ul>
    </section>
    <p class="hint">修改 <code>src/App.vue</code> 会触发 HMR 热重载</p>
  </main>
</template>

<style scoped>
main {
  max-width: 720px;
  margin: 4rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
  line-height: 1.6;
}
h1 {
  font-size: 2rem;
  margin-bottom: 0.25rem;
}
.subtitle {
  color: #666;
  margin-top: 0;
  margin-bottom: 2rem;
}
.status {
  background: #f5f5f5;
  border-radius: 8px;
  padding: 1.25rem 1.5rem;
}
.status h2 {
  font-size: 1.1rem;
  margin-top: 0;
  margin-bottom: 0.75rem;
}
.status ul {
  margin: 0;
  padding-left: 1.25rem;
}
.status li {
  margin: 0.35rem 0;
}
.hint {
  margin-top: 1.5rem;
  color: #999;
  font-size: 0.9rem;
}
code {
  background: #e8e8e8;
  padding: 0.1rem 0.35rem;
  border-radius: 3px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.9em;
}
</style>
