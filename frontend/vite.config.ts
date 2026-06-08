import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

//心理学实验前端 — dev配置
//容器内监听0.0.0.0:5173，HMR走 webpack-style websocket
//代理：dev期同容器内 backend 在4000，需要把 /api 反代过去
export default defineConfig({
 plugins: [vue()],
 server: {
 host: '0.0.0.0',
 port:5173,
 strictPort: true,
 proxy: {
 // 前端 fetch('/api/v1/...') → backend http://localhost:4000/api/v1/...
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
 preview: {
 host: '0.0.0.0',
 port:5173,
 },
})
