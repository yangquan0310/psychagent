import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'

//心理学实验前端 — dev配置
//容器内监听0.0.0.0:5173，HMR走 webpack-style websocket
//代理：dev期同容器内 backend 在4000，需要把 /api 反代过去
export default defineConfig({
  plugins: [vue()],
  resolve: {
  alias: {
  '@': path.resolve(__dirname, 'src'),
  },
  },
  server: {
  host: '0.0.0.0',
  port:5173,
  strictPort: true,
  proxy: {
  // 前端 fetch('/api/...') → backend http://localhost:4000/api/...
  '/api': {
  target: 'http://localhost:4000',
  changeOrigin: true,
  },
  },
  watch: {
  //容器内 bind mount，polling防止事件丢失
  usePolling: true,
  interval:300,
  },
  },
  // monaco-editor workers + 语言包按需拆包
  optimizeDeps: {
  include: ['monaco-editor/esm/vs/language/typescript/ts.worker'],
  },
  build: {
  rollupOptions: {
  output: {
  manualChunks: {
  // 单独把 monaco 拆出，避免污染主 chunk
  monaco: ['monaco-editor'],
  },
  },
  },
  },
  preview: {
  host: '0.0.0.0',
  port:5173,
  },
})
