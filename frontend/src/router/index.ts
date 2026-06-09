// Vue Router 配置
//
// 路由：
// - /                          简易首页（v0.3.0 占位）
// - /login                     登录/注册
// - /runs/new                  实验参与（ParticipantView）
// - 旧 demo 路径 /v2-demo      保留 v0.2.0 4 步 demo
//
// 设计：history 模式 + 全部走相对路径（dev 走 vite，prod 走 nginx 同源）

import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import ParticipantView from '../views/ParticipantView.vue'
import LoginView from '../views/LoginView.vue'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('../views/HomeView.vue'),
  },
  {
    path: '/login',
    name: 'login',
    component: LoginView,
  },
  {
    path: '/runs/new',
    name: 'run-new',
    component: ParticipantView,
  },
  // v0.2.0 demo 保留路径
  {
    path: '/v2-demo',
    name: 'v2-demo',
    component: () => import('../views/LegacyDemoView.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/NotFoundView.vue'),
  },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})
