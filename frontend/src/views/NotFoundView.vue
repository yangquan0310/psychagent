<script setup lang="ts">
// 404 页面
import Button from '../components/ui/Button.vue'
import { useRouter } from 'vue-router'

const router = useRouter()
function goHome() { void router.push({ name: 'projects' }) }
function goLogin() { void router.push({ name: 'login' }) }
</script>

<template>
  <div class="nf">
    <div class="nf-code">404</div>
    <h1 class="nf-title">页面不存在</h1>
    <p class="nf-desc">你访问的路径可能已被删除、归档，或从未存在过。</p>
    <div class="nf-actions">
      <Button variant="secondary" @click="goLogin">去登录</Button>
      <Button variant="primary" @click="goHome">返回项目列表</Button>
    </div>
  </div>
</template>

<style scoped>
.nf {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  text-align: center;
  padding: var(--space-16) var(--space-4);
  min-height: 60vh;
}
.nf-code {
  font-size: 96px;
  font-weight: var(--fw-bold);
  line-height: 1;
  background: var(--accent-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  letter-spacing: -4px;
}
.nf-title { font-size: var(--fs-2xl); color: var(--text-1); }
.nf-desc { color: var(--text-2); max-width: 420px; }
.nf-actions { display: flex; gap: var(--space-2); margin-top: var(--space-3); }
</style>
