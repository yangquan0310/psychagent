// 入口 —— 注册 Pinia + Router + 加载 design system CSS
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
