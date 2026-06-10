/**
 * 应用入口 —— 安装 pinia + router，加载 design system CSS，再挂到 #app
 */

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import { router } from './router'

import './design/tokens.css'
import './design/base.css'
import './design/animations.css'
const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')
