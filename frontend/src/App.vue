<script setup lang="ts">
// 心理学实验前端 — 根组件
// v0.3.0+：仅做 layout，路由由 vue-router 接管

import { RouterView, RouterLink, useRoute } from 'vue-router'
import { computed } from 'vue'

const route = useRoute()
const isLegacy = computed<boolean>(() => route.name === 'v2-demo')
</script>

<template>
  <div class="app">
    <nav class="app__nav" v-if="!isLegacy">
      <RouterLink to="/" class="brand">experiment-app</RouterLink>
      <span class="spacer" />
      <RouterLink to="/v2-demo" class="muted">v0.2.0 demo</RouterLink>
    </nav>
    <RouterView />
  </div>
</template>

<style>
/* 全局样式 —— minimal */
html, body, #app {
  margin: 0;
  padding: 0;
  min-height: 100vh;
}
body {
  background: #fafafa;
  color: #1a1a1a;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}
* {
  box-sizing: border-box;
}
</style>

<style scoped>
.app__nav {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 1.5rem;
  background: #fff;
  border-bottom: 1px solid #d0d7de;
}
.brand {
  font-weight: 600;
  color: #1a1a1a;
  text-decoration: none;
}
.brand:hover { color: #2563eb; }
.spacer { flex: 1; }
.muted { color: #6e7681; text-decoration: none; font-size: 0.9rem; }
.muted:hover { color: #2563eb; }
</style>
