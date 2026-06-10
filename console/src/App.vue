<script setup lang="ts">
/**
 * App.vue —— console 根组件
 * v0.3.4 最小框架：仅展示项目信息，业务 UI 后续补
 */
import pkg from '../package.json'

const info = {
  name: 'console',
  description: '心理学实验/问卷 — 运维 web 控制台（Vue 3 + Vite + TS）',
  version: pkg.version,
  status: 'placeholder',
  designed: 'v0.1.1',
}
</script>

<template>
  <main class="console">
    <h1>{{ info.name }} · 运维 web</h1>
    <p class="lead">{{ info.description }}</p>

    <section class="card">
      <h2>状态</h2>
      <p>
        <code>v{{ info.version }}</code> ·
        <span class="tag">{{ info.status }}</span> ·
        设计版本：<code>{{ info.designed }}</code>
      </p>
    </section>

    <section class="card">
      <h2>下一步</h2>
      <ul>
        <li>设计 system tokens（参考 studio 已有 token）</li>
        <li>AppShell（sidebar + topbar）</li>
        <li>路由：项目列表 / 系统监控 / 数据备份 / 审计日志</li>
        <li>调 ops API（<code>/ops-api/*</code> 反代到 5000）</li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.console {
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
.tag {
  display: inline-block;
  background: #fff8c5;
  border: 1px solid #d4a72c;
  color: #7d4e00;
  border-radius: 3px;
  padding: 0.1rem 0.4rem;
  font-size: 0.85rem;
}
ul { padding-left: 1.5rem; }
li { margin: 0.3rem 0; }
</style>
