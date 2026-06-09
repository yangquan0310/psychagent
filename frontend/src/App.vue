<script setup lang="ts">
/**
 * App.vue —— 应用根
 *  - 包一层 AppShell（统一 sidebar + topbar）
 *  - 公开路由（login/register/runs-new/v2-demo）走 AppShell 的 public-root 分支（不显示导航）
 */

import { RouterView } from 'vue-router'
import AppShell from '@/components/AppShell.vue'
</script>

<template>
  <AppShell>
    <RouterView />
  </AppShell>
</template>

<style>
/* 根容器 —— 让 AppShell 占满 viewport */
#app {
  min-height: 100vh;
}
</style>