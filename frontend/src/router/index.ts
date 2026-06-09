// 路由 —— 登录/注册公开，其余受守卫保护
import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { useAuthStore } from '../stores/auth'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    redirect: '/projects',
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { public: true, layout: 'auth' },
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('../views/RegisterView.vue'),
    meta: { public: true, layout: 'auth' },
  },
  {
    path: '/projects',
    name: 'projects',
    component: () => import('../views/ProjectsListView.vue'),
  },
  {
    path: '/projects/:id',
    name: 'project-detail',
    component: () => import('../views/ProjectDetailView.vue'),
    props: true,
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/NotFoundView.vue'),
    meta: { public: true },
  },
  // v0.3.0 业务：被试端入口（iframe runtime 沙箱跑 program.js）
  // 公开路由 —— 被试无需登录即可参与
  {
    path: '/runs/new',
    name: 'run-new',
    component: () => import('../views/ParticipantView.vue'),
    meta: { public: true },
  },
  // v0.2.0 demo 兼容路径 —— 保留 4 步状态机旧入口
  {
    path: '/v2-demo',
    name: 'v2-demo',
    component: () => import('../views/LegacyDemoView.vue'),
    meta: { public: true },
  },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (!auth.ready) {
    await auth.restore()
  }
  if (to.meta.public) {
    // 已登录访问 /login 或 /register → 跳到 /projects
    if (auth.isAuthenticated && (to.name === 'login' || to.name === 'register')) {
      return { name: 'projects' }
    }
    return true
  }
  if (!auth.isAuthenticated) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  return true
})
