<script setup lang="ts">
/**
 * App.vue —— 根布局
 * 顶部 header（用户信息 + 登出）+ 主区（router-view）
 */

import { computed } from 'vue'
import { RouterView, useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()

const displayName = computed<string>(() => {
  if (!auth.user) return ''
  return auth.user.display_name?.trim() || auth.user.email
})

function onLogout(): void {
  auth.logout()
  void router.push({ name: 'login' })
}
</script>

<template>
  <div class="app-root">
    <header v-if="auth.isAuthenticated" class="app-header">
      <div class="brand">
        <span class="brand-dot" />
        <span class="brand-text">心理学实验 / 问卷平台</span>
      </div>
      <nav class="header-nav">
        <RouterLink to="/projects" class="nav-link">项目</RouterLink>
      </nav>
      <div class="user-block">
        <span class="user-name" :title="auth.user?.email">{{ displayName }}</span>
        <button type="button" class="btn-link" @click="onLogout">登出</button>
      </div>
    </header>

    <main class="app-main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.app-root {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #fafafa;
  color: #1a1a1a;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}

.app-header {
  display: flex;
  align-items: center;
  gap: 1.5rem;
  padding: 0.6rem 1.5rem;
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
}
.brand-dot {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 50%;
  background: #2563eb;
  display: inline-block;
}

.header-nav {
  display: flex;
  gap: 0.75rem;
  flex: 1;
}
.nav-link {
  color: #475569;
  text-decoration: none;
  padding: 0.35rem 0.7rem;
  border-radius: 6px;
  font-size: 0.95rem;
}
.nav-link:hover,
.nav-link.router-link-active {
  background: #f1f5f9;
  color: #1e293b;
}

.user-block {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: #475569;
  font-size: 0.9rem;
}
.user-name {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.btn-link {
  background: transparent;
  border: 1px solid #cbd5e1;
  color: #334155;
  padding: 0.3rem 0.7rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
}
.btn-link:hover {
  background: #f1f5f9;
}

.app-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
</style>
