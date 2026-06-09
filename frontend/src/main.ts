// 心理学实验前端 — 入口
// v0.3.0+：用 vue-router 替换 v0.2.0 4 步状态机

import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'

const app = createApp(App)
app.use(router)
app.mount('#app')
