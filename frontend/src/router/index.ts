/**
 * 前端路由（vue-router 4.x）
 *
 * 设计：
 * - /login /register 公开
 * - /lobby 实验大厅（跨用户列已发布项目）
 * - /projects 列表（受 auth 守卫）
 * - /projects/:id 详情（tab 容器；4 个 tab 在组件内 ref 状态切换）
 * - /experiments/:id 实验着陆页（v0.3.1+，项目介绍 + 同意书 + 开始实验，受 auth 守卫）
 * - /runs/new 被试端入口（v0.3.0 iframe runtime，公开）
 * - /v2-demo v0.2.0 兼容 demo（公开）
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
    path: '/lobby',
    name: 'lobby',
    component: () => import('@/views/LobbyView.vue'),
    meta: { title: '实验大厅' },
  },
  {
    path: '/projects/:id',
    name: 'project-detail',
    component: () => import('@/views/ProjectDetailView.vue'),
    props: true,
  },
  {
    // v0.3.1+ 实验着陆页：项目介绍 + 知情同意书 + 开始实验按钮
    // 所有登录用户都从这进（不区分主试/被试，靠业务上下文判定）
    path: '/experiments/:id',
    name: 'experiment',
    component: () => import('@/views/ExperimentView.vue'),
    props: true,
    meta: { title: '实验' },
  },
  {
    // 单一路由：项目详情 —— 容器 + 4 个 tab（Overview / Materials / AI 协作 / Danger）
    // tab 切换在 ProjectDetailView 内部用 ref 状态管理（不嵌套子路由，避免 ChatTabView 状态在切 tab 时丢失）
    path: '/projects/:id',
    name: 'project-detail',
    component: () => import('@/views/ProjectDetailView.vue'),
    props: true,
  },
  // v0.3.0 业务：被试端入口（iframe runtime 沙箱跑 program.js）
  // 公开路由 —— 被试无需登录即可参与
  {
    path: '/runs/new',
    name: 'run-new',
    component: () => import('@/views/ParticipantView.vue'),
    meta: { public: true },
  },
  // v0.2.0 兼容路径 —— 现在指 v0.3.0 iframe runtime demo
  // （v0.2.0 的 4 步状态机旧入口已在 v0.3.0 被 iframe 沙箱取代；保留路径以防旧链接失效）
  {
    path: '/v2-demo',
    name: 'v2-demo',
    component: () => import('@/views/ParticipantView.vue'),
    meta: { public: true },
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
