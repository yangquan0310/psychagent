<script setup lang="ts">
// AppLayout —— 受保护页面公共布局
// 顶部：品牌 + 当前 user + 登出
import { useAuthStore } from '../stores/auth'
import { useRouter } from 'vue-router'

const auth = useAuthStore()
const router = useRouter()

function onLogout() {
  auth.logout()
  void router.push({ name: 'login' })
}
</script>

<template>
  <div class="app-shell">
    <header class="app-header bg-glass">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">◈</span>
        <span class="brand-text">Experiment Workbench</span>
      </div>
      <nav class="app-nav">
        <RouterLink to="/projects" class="nav-link">Projects</RouterLink>
      </nav>
      <div class="app-user" v-if="auth.user">
        <span class="user-email" :title="auth.user.email">{{ auth.user.email }}</span>
        <button class="logout-btn" type="button" @click="onLogout">登出</button>
      </div>
    </header>
    <main class="app-main">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.app-header {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  display: flex;
  align-items: center;
  gap: var(--space-6);
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--border-1);
  height: 56px;
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: var(--fw-semibold);
  font-size: var(--fs-md);
}
.brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius-md);
  background: var(--accent-grad);
  color: var(--text-1);
  font-size: 14px;
  box-shadow: var(--shadow-glow);
}
.brand-text {
  background: var(--accent-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  letter-spacing: 0.2px;
}

.app-nav {
  display: flex;
  gap: var(--space-2);
  flex: 1;
  margin-left: var(--space-4);
}
.nav-link {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  color: var(--text-2);
  font-size: var(--fs-md);
  transition: all var(--duration-fast) var(--ease-out);
}
.nav-link:hover {
  color: var(--text-1);
  background: var(--bg-2);
}
.nav-link.router-link-exact-active {
  color: var(--text-1);
  background: var(--bg-2);
}

.app-user {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.user-email {
  color: var(--text-2);
  font-size: var(--fs-sm);
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.logout-btn {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-2);
  font-size: var(--fs-sm);
  transition: all var(--duration-fast) var(--ease-out);
}
.logout-btn:hover {
  color: var(--text-1);
  border-color: var(--border-3);
  background: var(--bg-2);
}

.app-main {
  flex: 1;
  padding: var(--space-8) var(--space-6);
  max-width: 1200px;
  width: 100%;
  margin: 0 auto;
}
</style>
