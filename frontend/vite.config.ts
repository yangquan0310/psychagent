import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import fs from 'node:fs'

//心理学实验前端 — dev配置
//容器内监听0.0.0.0:5173，HMR走 webpack-style websocket
//代理：dev期同容器内 backend 在4000，需要把 /api 反代过去

/**
 * jsPsych 资源（v0.3.1+）
 *
 * jspsych 包的 package.json `exports` 字段只暴露 `.` 和 `./css/*`，
 * **不暴露** `dist/index.browser.min.js`（unpkg 用的 UMD bundle）。
 * Vite import-analysis 卡 exports 校验 → 直接 import 子路径会 500。
 *
 * 解决：用一个 Vite 插件，**在解析期**把 `virtual:jspsych-umd` /
 * `virtual:jspsych-survey-likert-umd` / `virtual:jspsych-css` 转成
 * 真实文件路径，再交给 ?raw 把文件读成字符串进 bundle。
 *
 * 这样：
 *   - 不绕开 exports（用的就是 pnpm 真实文件）
 *   - 不需要复制到 public/
 *   - 走 ?raw → 编译期 inline → 零网络、零 CORS
 *
 * 文件路径通过 pnpm 真实 store 目录直读（pnpm 把所有子依赖 install 到
 * node_modules/.pnpm/<name>@<version>/node_modules/<name>/），绕开 exports
 * 限制（require.resolve 也卡 exports）。
 */
function jsPsychResolve() {
  // pnpm 把 jspsych 装在 monorepo 根的 .pnpm（workspace hoisting 关闭时）
  // frontend/node_modules/.pnpm/ 是个符号链接
  // 实际数据：/workspace/node_modules/.pnpm/jspsych@8.2.3/node_modules/jspsych/
  const candidates = [
    '/workspace/node_modules/.pnpm',
    '/workspace/frontend/node_modules/.pnpm',
  ]
  const pnpmStore = candidates.find((d) => fs.existsSync(d))
  if (!pnpmStore) {
    throw new Error(
      `[vite.jsPsychResolve] pnpm store not found under ${candidates.join(' or ')}`,
    )
  }

  // 在 .pnpm 下找 jspsych@*/node_modules/jspsych/ 与 plugin-survey-likert@*/node_modules/@jspsych/plugin-survey-likert/
  function findPnpmDir(pkg: string, scope?: string): string {
    const prefix = scope ? `${scope}+${pkg}@` : `${pkg}@`
    const allEntries = fs.readdirSync(pnpmStore as string)
    const entries = allEntries.filter((e) => e.startsWith(prefix))
    if (entries.length === 0) {
      throw new Error(
        `[vite.jsPsychResolve] no ${prefix}* in ${pnpmStore}`,
      )
    }
    // 多个版本取最新（字典序最大）—— v0.3.1 dev 只有 1 个版本
    entries.sort()
    const chosen = entries.at(-1) as string
    const subPath = scope
      ? `node_modules/${scope}/${pkg}`
      : `node_modules/${pkg}`
    return path.join(pnpmStore as string, chosen, subPath)
  }

  const jsPsychDir = findPnpmDir('jspsych')
  const surveyLikertDir = findPnpmDir('plugin-survey-likert', '@jspsych')

  const umdPath = path.join(jsPsychDir, 'dist/index.browser.min.js')
  const cssPath = path.join(jsPsychDir, 'css/jspsych.css')
  const surveyUmdPath = path.join(surveyLikertDir, 'dist/index.browser.min.js')

  if (!fs.existsSync(umdPath)) {
    throw new Error(
      `[vite.jsPsychResolve] expected ${umdPath} to exist (jspsych UMD bundle)`,
    )
  }
  if (!fs.existsSync(surveyUmdPath)) {
    throw new Error(
      `[vite.jsPsychResolve] expected ${surveyUmdPath} to exist (survey-likert UMD bundle)`,
    )
  }
  if (!fs.existsSync(cssPath)) {
    throw new Error(
      `[vite.jsPsychResolve] expected ${cssPath} to exist (jspsych.css)`,
    )
  }

  return {
    name: 'jspsych-resolve',
    resolveId(id: string) {
      // 把 virtual:jspsych-umd 标记成虚拟 ID（resolveId 不返回 null 也不返回真路径
      // —— Vite 把它当作无对应文件的"标记"，下一阶段 load 钩子接管）
      if (id === 'virtual:jspsych-umd') return '\0virtual:jspsych-umd'
      if (id === 'virtual:jspsych-survey-likert-umd') {
        return '\0virtual:jspsych-survey-likert-umd'
      }
      if (id === 'virtual:jspsych-css') return '\0virtual:jspsych-css'
      return null
    },
    load(id: string) {
      if (id === '\0virtual:jspsych-umd') {
        return `export default ${JSON.stringify(readJsWithoutSourcemap(umdPath))}`
      }
      if (id === '\0virtual:jspsych-survey-likert-umd') {
        return `export default ${JSON.stringify(
          readJsWithoutSourcemap(surveyUmdPath),
        )}`
      }
      if (id === '\0virtual:jspsych-css') {
        return `export default ${JSON.stringify(
          fs.readFileSync(cssPath, 'utf-8'),
        )}`
      }
      return null
    },
  }
}

/**
 * 读 JS 文件并 strip 末尾的 `//# sourceMappingURL=...` 注释。
 *
 * 原因：sandbox iframe 的 CSP 是 `connect-src 'none'`（不允许任何 fetch），
 *       但 jsPsych 8.2.3 的 dist/index.browser.min.js 末尾有
 *       `//# sourceMappingURL=index.browser.min.js.map` 注释，
 *       浏览器执行时会自动 fetch sourcemap → CSP 拦截。
 *
 * 不 strip 的后果：sandbox console 报 "Connecting to ... violates
 *       Content Security Policy directive: 'connect-src 'none''"
 *       （虽然 jsPsych 主体仍能跑，但开发者体验差、且 prod sourcemap
 *        fetch 也会被拦）。
 *
 * 注：仅 strip **末尾**的 sourceMappingURL 注释（不在字符串字面量内），
 *     不修改其他内容。
 */
function readJsWithoutSourcemap(path: string): string {
  const src = fs.readFileSync(path, 'utf-8')
  // 匹配末尾（允许前面有空行）//# sourceMappingURL=...
  // 不贪婪 + 允许 URL 含引号或无引号
  return src.replace(
    /\n?\/\/#\s*sourceMappingURL=.*$/m,
    '',
  )
}

export default defineConfig({
  plugins: [vue(), jsPsychResolve()],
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
