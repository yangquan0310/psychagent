import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'

// 运维 web 控制台 — dev 配置
// 容器内监听 0.0.0.0:5180，HMR 走 Vite default websocket
// 代理：dev 期同容器内 ops 在 5000，console fetch('/ops-api/...') 走反代
// v0.3.4 最小框架：业务路由 + design system 后续补

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5180,
    strictPort: true,
    proxy: {
      // 前端 fetch('/ops-api/...') → ops http://localhost:5000/...
      // rewrite 把 /ops-api 前缀去掉再转发
      '/ops-api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ops-api/, ''),
      },
    },
    watch: {
      // 容器内 bind mount，polling 防止事件丢失
      usePolling: true,
      interval: 300,
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5180,
  },
})
