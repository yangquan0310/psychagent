/**
 * 前端路由（vue-router 4.x）
 *
 * 设计：
 * - /login /register 公开
 * - /projects 列表（受 auth 守卫）
 * - /projects/:id 详情（tab 容器）
 * - /projects/:id/chat "AI 协作" tab（重定向到默认 tab）
 * - 默认进入 /projects
 *
 * 鉴权守卫：未登录 → /login?next=<原路径>
 */

import {
  createRouter,
  createWebHistory,
  type RouteLocationNormalized,
  type RouteRecordRaw,
} from 'vue-router'

import { useAuthStore } from '@/stores/auth'

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true, title: '登录' },
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('@/views/RegisterView.vue'),
    meta: { public: true, title: '注册' },
  },
  {
    path: '/',
    redirect: '/projects',
  },
  {
    path: '/projects',
    name: 'projects',
    component: () => import('@/views/ProjectsListView.vue'),
    meta: { title: '我的项目' },
  },
  {
    path: '/projects/:id',
    component: () => import('@/views/ProjectDetailView.vue'),
    props: true,
    children: [
      {
        path: '',
        name: 'project-overview',
        component: () => import('@/views/OverviewTab.vue'),
        meta: { title: '项目概览' },
      },
      {
        path: 'chat',
        name: 'project-chat',
        component: () => import('@/views/chat/ChatTabView.vue'),
        meta: { title: 'AI 协作' },
      },
      {
        path: 'chat/:sessionId',
        name: 'project-chat-session',
        component: () => import('@/views/chat/ChatTabView.vue'),
        meta: { title: 'AI 协作' },
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/views/NotFoundView.vue'),
    meta: { public: true, title: '404' },
  },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})

// ---------- 鉴权守卫 ----------
router.beforeEach(async (to: RouteLocationNormalized) => {
  const auth = useAuthStore()
  // 首次进任意路由时尝试 bootstrap（仅一次）
  if (!auth.initializing && !auth.user && !auth.token) {
    await auth.bootstrap()
  }
  const isPublic = Boolean(to.meta.public)
  if (!isPublic && !auth.isAuthenticated) {
    return {
      name: 'login',
      query: { next: to.fullPath },
    }
  }
  if (isPublic && auth.isAuthenticated && (to.name === 'login' || to.name === 'register')) {
    // 已登录访问 /login 或 /register → 跳到 /projects
    return { name: 'projects' }
  }
  return true
})

router.afterEach((to) => {
  const baseTitle = '心理学实验平台'
  const t = (to.meta?.title as string | undefined) ?? ''
  document.title = t ? `${t} · ${baseTitle}` : baseTitle
})
