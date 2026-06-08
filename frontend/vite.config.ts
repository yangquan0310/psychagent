import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 心理学实验前端 — dev 配置
// 容器内监听 0.0.0.0:5173，HMR 走 webpack-style websocket
// VITE_API_BASE_URL / VITE_HERMES_URL 在 compose.yaml 里通过环境变量注入
export default defineConfig({
  plugins: [vue()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    watch: {
      // 容器内 bind mount，polling 防止事件丢失
      usePolling: true,
      interval: 300,
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
  },
})
