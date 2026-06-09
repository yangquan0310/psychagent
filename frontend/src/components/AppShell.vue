<script setup lang="ts">
/**
 * AppShell —— 应用统一外壳
 *  - 左侧 sidebar：logo + 主导航 + 底部用户区
 *  - 右侧 column：顶部 topbar + 主内容（slot）
 *  - 路由 meta.public 时不渲染外壳（login/register/runs 公开页用自己的全屏布局）
 *
 * 设计：
 *  - 学术专业 + 科技感 = 深色 glass + indigo/cyan 渐变 + 留白 + 等宽数字
 *  - 内嵌 SVG 图标（无依赖）
 */

import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const isPublic = computed<boolean>(() => Boolean(route.meta['public']))
const isFullscreen = computed<boolean>(
  // v0.3.1+：公开 + 全屏路由（被试端 /runs/new /v2-demo）—— 走 AppShell 但不渲染 sidebar
  () => isPublic.value && Boolean(route.meta['fullscreen']),
)

/* ============ 侧边栏折叠状态（localStorage 记忆） ============ */
const COLLAPSE_KEY = 'shell:sidebar-collapsed'
const isCollapsed = ref<boolean>(false)
const isCollapsedReady = ref<boolean>(false)

onMounted(() => {
  try {
    isCollapsed.value = localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    /* localStorage 不可用时保持默认展开 */
  }
  isCollapsedReady.value = true
})

watch(isCollapsed, (v) => {
  if (!isCollapsedReady.value) return
  try {
    localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0')
  } catch {
    /* ignore */
  }
})

function toggleSidebar(): void {
  isCollapsed.value = !isCollapsed.value
}

const displayName = computed<string>(() => {
  if (!auth.user) return ''
  return auth.user.display_name?.trim() || auth.user.email
})

const userInitials = computed<string>(() => {
  const name = displayName.value
  if (!name) return '?'
  // 取首字母（中文取第一个字）
  const first = name.charAt(0)
  if (/[\u4e00-\u9fa5]/.test(first)) return first
  return name.slice(0, 2).toUpperCase()
})

interface NavItem {
  to: string
  label: string
  icon: 'lobby' | 'dashboard'
  match: (path: string) => boolean
}

const navItems: NavItem[] = [
  {
    to: '/lobby',
    label: '实验大厅',
    icon: 'lobby',
    match: (p) => p.startsWith('/lobby'),
  },
  {
    to: '/projects',
    label: '工作台',
    icon: 'dashboard',
    match: (p) => p === '/' || p.startsWith('/projects'),
  },
]

const activePath = computed<string>(() => route.path)

const breadcrumb = computed<string>(() => {
  const map: Record<string, string> = {
    '/projects': '工作台',
    '/lobby': '实验大厅',
    '/login': '登陆',
    '/register': '注册',
  }
  if (map[route.path]) return map[route.path]
  if (route.path.startsWith('/projects/')) return '项目工作台'
  return ''
})

function onLogout(): void {
  auth.logout()
  void router.push({ name: 'login' })
}
</script>

<template>
  <div v-if="isFullscreen" class="public-root">
    <slot />
  </div>

  <div v-else :class="['shell', isCollapsed && 'is-collapsed']">
    <aside class="sidebar">
      <div class="sidebar-head">
        <RouterLink to="/projects" class="brand" :title="isCollapsed ? 'PsychAgent' : ''">
          <span class="brand-mark">
            <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <defs>
                <linearGradient id="brandGrad" x1="0" y1="0" x2="32" y2="32">
                  <stop offset="0%" stop-color="#6366f1" />
                  <stop offset="100%" stop-color="#22d3ee" />
                </linearGradient>
              </defs>
              <!-- AI Agent 抽象：中心节点 + 三个放射节点（神经突触风格） -->
              <circle cx="16" cy="16" r="3.5" fill="url(#brandGrad)" />
              <circle cx="6" cy="7" r="2" fill="url(#brandGrad)" opacity="0.85" />
              <circle cx="26" cy="9" r="2" fill="url(#brandGrad)" opacity="0.85" />
              <circle cx="16" cy="26" r="2" fill="url(#brandGrad)" opacity="0.85" />
              <path
                d="M7.5 8 L14 14 M24.5 10 L18 14 M16 24 L16 19"
                stroke="url(#brandGrad)"
                stroke-width="1.4"
                stroke-linecap="round"
                opacity="0.7"
              />
              <circle
                cx="16"
                cy="16"
                r="13"
                stroke="url(#brandGrad)"
                stroke-width="1.2"
                opacity="0.35"
              />
            </svg>
          </span>
          <span class="brand-text">
            <span class="brand-title">PsychAgent</span>
            <span class="brand-sub">PsychAgent PLATFORM</span>
          </span>
        </RouterLink>
        <button
          class="collapse-btn"
          type="button"
          :aria-label="isCollapsed ? '展开侧边栏' : '折叠侧边栏'"
          :aria-expanded="!isCollapsed"
          :title="isCollapsed ? '展开侧边栏' : '折叠侧边栏'"
          @click="toggleSidebar"
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              v-if="!isCollapsed"
              d="M15 18l-6-6 6-6"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <path
              v-else
              d="M9 6l6 6-6 6"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>

      <nav class="nav">
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          :class="['nav-item', item.match(activePath) && 'active']"
          :title="isCollapsed ? item.label : ''"
        >
          <span class="nav-icon" aria-hidden="true">
            <svg v-if="item.icon === 'dashboard'" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="7" height="7" rx="1.5" stroke="currentColor" stroke-width="1.6" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" stroke="currentColor" stroke-width="1.6" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" stroke="currentColor" stroke-width="1.6" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" stroke="currentColor" stroke-width="1.6" />
            </svg>
            <svg v-else-if="item.icon === 'lobby'" viewBox="0 0 24 24" fill="none">
              <!-- 门 / 大厅抽象：拱门 + 入场 -->
              <path
                d="M4 21h16M4 21V9a3 3 0 013-3h10a3 3 0 013 3v12"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
              <path
                d="M9 21v-5a3 3 0 013-3 3 3 0 013 3v5"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <circle cx="12" cy="9" r="1" fill="currentColor" />
            </svg>
          </span>
          <span class="nav-label">{{ item.label }}</span>
        </RouterLink>
      </nav>

      <div class="sidebar-foot">
        <div class="user-card" :title="isCollapsed ? displayName : ''">
          <div class="avatar">{{ userInitials }}</div>
          <div class="user-meta">
            <div class="user-name" :title="auth.user?.email">{{ displayName }}</div>
            <div class="user-email">{{ auth.user?.email }}</div>
          </div>
        </div>
        <button class="logout-btn" type="button" :title="isCollapsed ? '登出' : ''" @click="onLogout">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="logout-label">登出</span>
        </button>
      </div>
    </aside>

    <div class="col">
      <header class="topbar">
        <button
          v-if="isCollapsed"
          class="topbar-toggle"
          type="button"
          aria-label="展开侧边栏"
          title="展开侧边栏"
          @click="toggleSidebar"
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9 6l6 6-6 6"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <div class="crumb">
          <span class="crumb-home">PsychAgent</span>
          <span class="crumb-sep" aria-hidden="true">/</span>
          <span class="crumb-cur">{{ breadcrumb || '工作台' }}</span>
        </div>
        <div class="topbar-right">
          <span class="env-badge" title="当前环境">
            <span class="env-dot" />
            {{ auth.user ? '已登录' : '未登录' }}
          </span>
        </div>
      </header>

      <main class="main">
        <div class="main-inner">
          <slot />
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.public-root {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: var(--layout-sidebar-w) 1fr;
  background: var(--bg-0);
  background-image: var(--grid-line), var(--grad-mesh);
  background-size: var(--grid-line-size), 100% 100%;
  background-attachment: fixed;
  transition: grid-template-columns var(--duration-base) var(--ease-out);
}

.shell.is-collapsed {
  grid-template-columns: var(--layout-sidebar-w-collapsed) 1fr;
}

/* ============ Sidebar ============ */
.sidebar {
  display: flex;
  flex-direction: column;
  background: var(--bg-glass);
  backdrop-filter: blur(12px) saturate(140%);
  -webkit-backdrop-filter: blur(12px) saturate(140%);
  border-right: 1px solid var(--border-1);
  position: sticky;
  top: 0;
  height: 100vh;
  overflow: hidden;
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-5) var(--space-5);
  border-bottom: 1px solid var(--border-1);
  text-decoration: none;
  color: inherit;
  flex: 1;
  min-width: 0;
}

.sidebar-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  border-bottom: 1px solid var(--border-1);
  padding-right: var(--space-2);
}

.collapse-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-3);
  flex-shrink: 0;
  transition: all var(--duration-fast) var(--ease-out);
}
.collapse-btn:hover {
  background: var(--bg-2);
  color: var(--text-1);
}
.collapse-btn svg {
  width: 16px;
  height: 16px;
}
.brand-mark {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
}
.brand-mark svg {
  width: 100%;
  height: 100%;
  filter: drop-shadow(0 0 8px rgba(99, 102, 241, 0.4));
}
.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
.brand-title {
  font-size: var(--fs-lg);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  letter-spacing: 0.02em;
}
.brand-sub {
  font-size: var(--fs-xs);
  color: var(--text-3);
  font-family: var(--font-mono);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin-top: 2px;
}

.nav {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--space-4) var(--space-3);
}

.nav-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-3);
  border-radius: var(--radius-md);
  color: var(--text-2);
  text-decoration: none;
  font-size: var(--fs-md);
  font-weight: var(--fw-medium);
  transition: all var(--duration-fast) var(--ease-out);
  position: relative;
  white-space: nowrap;
  overflow: hidden;
}
.nav-item:hover {
  background: var(--bg-2);
  color: var(--text-1);
}
.nav-item.active {
  background: var(--bg-2);
  color: var(--text-1);
  box-shadow: inset 2px 0 0 var(--accent-1);
}
.nav-icon {
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.nav-icon svg {
  width: 100%;
  height: 100%;
}
.nav-label {
  flex: 1;
}

.sidebar-foot {
  padding: var(--space-3);
  border-top: 1px solid var(--border-1);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.user-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  background: var(--bg-2);
  border: 1px solid var(--border-1);
  border-radius: var(--radius-md);
  white-space: nowrap;
  overflow: hidden;
}
.avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-grad);
  color: var(--text-inverse);
  font-size: var(--fs-sm);
  font-weight: var(--fw-semibold);
  flex-shrink: 0;
}
.user-meta {
  flex: 1;
  min-width: 0;
}
.user-name {
  font-size: var(--fs-sm);
  color: var(--text-1);
  font-weight: var(--fw-medium);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.user-email {
  font-size: var(--fs-xs);
  color: var(--text-3);
  font-family: var(--font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.logout-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background: transparent;
  border: 1px solid var(--border-1);
  border-radius: var(--radius-md);
  color: var(--text-2);
  font-size: var(--fs-sm);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-out);
}
.logout-btn:hover {
  background: var(--bg-2);
  color: var(--text-1);
  border-color: var(--border-2);
}
.logout-btn svg {
  width: 14px;
  height: 14px;
}

/* ============ 折叠态 ============ */
.shell.is-collapsed .brand {
  padding: var(--space-5) var(--space-3);
  justify-content: center;
}
.shell.is-collapsed .brand-text,
.shell.is-collapsed .nav-label,
.shell.is-collapsed .user-meta,
.shell.is-collapsed .logout-label {
  display: none;
}
.shell.is-collapsed .sidebar-head {
  flex-direction: column;
  padding: var(--space-2);
  gap: var(--space-2);
  align-items: center;
}
.shell.is-collapsed .brand {
  padding: var(--space-3) 0;
  border-bottom: none;
  width: 100%;
  justify-content: center;
}
.shell.is-collapsed .nav {
  padding: var(--space-4) var(--space-2);
  align-items: center;
}
.shell.is-collapsed .nav-item {
  justify-content: center;
  padding: var(--space-3);
}
.shell.is-collapsed .sidebar-foot {
  padding: var(--space-2);
  align-items: center;
}
.shell.is-collapsed .user-card {
  justify-content: center;
  padding: var(--space-2);
}
.shell.is-collapsed .logout-btn {
  padding: var(--space-2);
}
.shell.is-collapsed .collapse-btn {
  width: 32px;
  height: 32px;
}

.topbar-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-3);
  flex-shrink: 0;
  transition: all var(--duration-fast) var(--ease-out);
  margin-right: var(--space-3);
}
.topbar-toggle:hover {
  background: var(--bg-2);
  color: var(--text-1);
}
.topbar-toggle svg {
  width: 18px;
  height: 18px;
}

/* ============ Right column ============ */
.col {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.topbar {
  height: var(--layout-topbar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--space-6);
  background: var(--bg-glass);
  backdrop-filter: blur(12px) saturate(140%);
  -webkit-backdrop-filter: blur(12px) saturate(140%);
  border-bottom: 1px solid var(--border-1);
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
}

.crumb {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--fs-sm);
}
.crumb-home {
  color: var(--text-3);
}
.crumb-sep {
  color: var(--text-3);
}
.crumb-cur {
  color: var(--text-1);
  font-weight: var(--fw-medium);
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.env-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 4px var(--space-3);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-full);
  font-size: var(--fs-xs);
  color: var(--text-2);
  font-family: var(--font-mono);
}
.env-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
  box-shadow: 0 0 6px var(--success);
}

/* ============ Main ============ */
.main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.main-inner {
  flex: 1;
  width: 100%;
  max-width: var(--layout-content-max);
  margin: 0 auto;
  padding: var(--space-6);
}

@media (max-width: 768px) {
  .shell {
    grid-template-columns: 1fr;
  }
  .sidebar {
    display: none;
  }
  .main-inner {
    padding: var(--space-4);
  }
}
</style>