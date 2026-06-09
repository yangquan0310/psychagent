<script setup lang="ts">
// 404 兜底
import { useRoute } from 'vue-router'
const route = useRoute()
</script>

<template>
  <main class="nf">
    <h1>404</h1>
    <p>路径 <code>{{ route.fullPath }}</code> 不存在。</p>
    <p><a href="/">返回首页</a></p>
  </main>
</template>

<style scoped>
.nf {
  max-width: 480px;
  margin: 4rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
  text-align: center;
}
h1 { font-size: 3rem; margin: 0; }
code { background: #f6f8fa; padding: 0.1rem 0.3rem; border-radius: 3px; }
a { color: #2563eb; }
</style>
