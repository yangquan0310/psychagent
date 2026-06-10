import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'

//心理学实验前端 — dev配置
//容器内监听0.0.0.0:5173，HMR走 webpack-style websocket
//代理：dev期同容器内 backend 在4000，需要把 /api 反代过去

// v0.3.2-pre-beta：移除 jsPsychResolve()插件与 readJsWithoutSourcemap()工具。
// 历史：v0.3.1引入，把 jsPsych / plugin-survey-likert / jspsych.css 通过
// virtual module编译期 inline 到 bundle。当时 sandbox还没走 CDN。
// v0.3.2修复集改走 unpkg CDN（backend hermes.ts + __smoke_validator.ts + frontend
// postMessage.ts 已锁定），virtual module没人用 →拆掉。
// v0.4.x 真要本地化 jsPsych 时整套重写（不要再 un-ignore +拉旧 public/资产）。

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
 //单独把 monaco拆出，避免污染主 chunk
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
