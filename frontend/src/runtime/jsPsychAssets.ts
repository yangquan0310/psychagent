/**
 * jsPsych 资源本地化（v0.3.1+）
 *
 * 问题：hermes 写出来的 program.js 倾向于用 <script src="https://unpkg.com/jspsych">
 * 引用 jsPsych。iframe sandbox 即使允许 https: 脚本：
 *   - unpkg 在国内网络慢/超时/被墙
 *   - 即便能下，sandbox 内运行时序依赖网络
 *
 * 修复：sandbox srcdoc 里直接 inline jsPsych + 常用 plugin + 样式表。
 * iframe sandbox="allow-scripts"（**不** allow-same-origin）→ origin 是 null，
 * fetch 同源 dev server 会被 CORS block。所以**走 Vite ?raw**：
 *   - 编译期把 pnpm 里的 jspsych 文件 import 成字符串
 *   - buildSandboxSrcdoc 拼接进 srcdoc 的 <script>{js}</script><style>{css}</style>
 *   - 零网络、零 CORS、零 race
 *
 * 当前只 inline jsPsych 主库 + survey-likert plugin + jspsych.css。
 * 其他 plugin（如 html-keyboard-response）需要时再加。
 *
 * 历史：
 * - v1：复制到 public/ + <script src> 引用 → sandbox fetch 被 CORS block，弃
 * - v2：?raw import 字符串 + 同步 inline ← 当前
 */

import jsPsychSource from 'virtual:jspsych-umd'
import surveyLikertSource from 'virtual:jspsych-survey-likert-umd'
import jsPsychCssSource from 'virtual:jspsych-css'

/**
 * jsPsych 8 UMD bundle 结构：
 *   var jsPsychModule = (function (exports) { ...; exports.initJsPsych = initJsPsych; return exports; })({});
 *   var initJsPsych = jsPsychModule.initJsPsych;   // ← 这条 var 在 IIFE 之后
 *
 * sandbox iframe 里 inline 注入后：
 *   - `jsPsychModule` 作为 var 在 script scope（不挂 window）
 *   - `initJsPsych` 也作为 var（hoist 到 script 顶部，未赋值时是 undefined）
 *   - 程序写 `const jsPsych = initJsPsych(...)` 报 ReferenceError
 *
 * 解决：在 UMD 字符串末尾**追加** 一段显式 global 导出代码，
 * 从 `jsPsychModule` 取值赋给 window.*（绕开 var 的 hoist 问题）。
 *
 * 注意：v0.3.2 修复后 hermes 程序可以同时用：
 *   - `const jsPsych = initJsPsych(...)`           ← 简洁
 *   - `const jsPsych = jsPsychModule.initJsPsych(...)` ← 兜底
 *   - `const jsPsych = window.initJsPsych(...)`     ← 兜底
 */
function withJsPsychModuleGlobals(src: string, names: string[]): string {
  const assignments = names.map((n) => `window.${n} = jsPsychModule.${n};`).join('\n')
  return `${src}\n;${assignments}`
}

/**
 * Plugin UMD（如 survey-likert）结构：
 *   var jsPsychSurveyLikert = (function (l) { ... return d; })(jsPsychModule);
 *
 * 这种 IIFE 末尾 `var x = (function(){...})(...)` 会立即 hoist +赋值，
 * 所以 `jsPsychSurveyLikert` 在 script scope 可见（**但**不挂 global）。
 * 直接 window.x = x 即可。
 */
function withLocalGlobals(src: string, names: string[]): string {
  const assignments = names.map((n) => `window.${n} = ${n};`).join('\n')
  return `${src}\n;${assignments}`
}

/** 同步 bundle —— Vite ?raw 在 import 期就完成内联 */
export const jsPsychBundle = {
  js: withJsPsychModuleGlobals(jsPsychSource, [
    'initJsPsych',
    'jsPsych',
  ]),
  surveyLikert: withLocalGlobals(surveyLikertSource, [
    'jsPsychSurveyLikert',
  ]),
  css: jsPsychCssSource,
}

/**
 * 检查 programJs 里是否引用了 jsPsych CDN（unpkg / jsdelivr / cdnjs）。
 * 命中返回 true 让 buildSandboxSrcdoc 决定是否替换。
 */
export function needsJsPsychInline(programJs: string): boolean {
  return /https?:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)[^"'\s]*jspsych/i.test(
    programJs,
  )
}

/**
 * v1 异步接口（fetch /jspsych-assets/...）—— 保留为兼容层，但实际不推荐。
 * 当前实现直接返回同步 bundle（cache 命中立即 resolve）。
 */
export async function loadJsPsychBundle(): Promise<{
  js: string
  surveyLikert: string
  css: string
}> {
  return jsPsychBundle
}
