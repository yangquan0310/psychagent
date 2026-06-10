/**
 * v0.3.2+：program_html 最小可运行性校验
 *
 * 背景：hermes Agent 在 publish 时把生成的 HTML 文档 POST 给 backend，
 * backend 写入 app_versions.program_html TEXT。被试端 iframe sandbox 渲染这个
 * 文档。如果 hermes 输出的是"残壳"（比如只有 jsPsych CDN 引用但没有调用代码），
 * iframe 加载后啥也不做、被试看到空白、3 秒后被父组件兜底判 abandoned。
 *
 * 防御：在 backend publishVersion 写库前**必须**通过本校验，否则整个请求 400 拒收。
 * 这一层是硬约束，配合 `.hermes/skills/psychology-experiments/SKILL.md` 的
 * "v0.3.2+ 输出契约"软约束一起使用。
 *
 * 校验项（与 SKILL.md 对齐）：
 *  1) 非空、字节数 ≥ MIN_BYTES（防 `<!DOCTYPE html><html></html>` 占位）
 *  2) 文档以 `<` 开头（HTML 文档路径，v0.3.2 sandbox 已切到 HTML 渲染）
 *  3) 至少一个 `<script` 块（无脚本=无逻辑）
 *  4) 包含 `initJsPsych(` 或 `jsPsychModule.initJsPsych(`（jsPsych 实例必须被创建）
 *  5) 包含 `jsPsych.run(`（timeline 必须真的启动，不能光定义不 run）
 *  6) 至少引用一次 jsPsych 主库（`<script src="...jspsych...">` 或内联 jsPsych 代码）
 *
 * 错误返回结构化的 `{ ok: false, reason: 'xxx', details: '...' }`，让
 * publish 路由直接 400 给 hermes / 前端调试面板看到具体原因。
 */

const MIN_BYTES = 200

/** 单条校验规则的结果 */
export interface ValidationOk {
  ok: true
}
export interface ValidationFail {
  ok: false
  reason: string
  details: string
}
export type ValidationResult = ValidationOk | ValidationFail

/**
 * 校验 program_html 是否满足最小可运行性契约。
 * 任何一条不满足即返回 { ok: false }，附 reason / details。
 *
 * @param programHtml 来自 hermes publish 的完整 HTML 文档
 * @returns ValidationResult
 */
export function validateProgramHtml(programHtml: string): ValidationResult {
  // 1) 非空 + 字节下限
  const bytes = Buffer.byteLength(programHtml, 'utf-8')
  if (bytes === 0) {
    return fail('empty', 'program_html is empty')
  }
  if (bytes < MIN_BYTES) {
    return fail(
      'too_small',
      `program_html too small: ${bytes} bytes < ${MIN_BYTES} (likely placeholder/shell HTML)`,
    )
  }

  // 2) HTML 文档路径（v0.3.2 sandbox 走 buildHtmlSandboxSrcdoc）
  const trimmed = programHtml.trimStart()
  if (!trimmed.startsWith('<')) {
    return fail(
      'not_html',
      'program_html must be a complete HTML document (starts with "<"); pure JS path is deprecated since v0.3.2',
    )
  }

  // 3) 至少一个 <script 块
  if (!/<script\b/i.test(programHtml)) {
    return fail(
      'no_script_tag',
      'program_html has no <script> block; nothing will run in iframe sandbox',
    )
  }

  // 4) jsPsych 实例必须被创建
  if (
    !/\binitJsPsych\s*\(/.test(programHtml) &&
    !/jsPsychModule\.initJsPsych\s*\(/.test(programHtml)
  ) {
    return fail(
      'no_initJsPsych',
      'program_html does not call initJsPsych(...) or jsPsychModule.initJsPsych(...); jsPsych instance will not be created',
    )
  }

  // 5) timeline 必须真的启动
  if (!/\bjsPsych\.run\s*\(/.test(programHtml)) {
    return fail(
      'no_jspsych_run',
      'program_html does not call jsPsych.run(...); timeline defined but never started',
    )
  }

  // 6) 必须引用 jsPsych 主库（外部 src 或 inline 字符串），且 **版本 ≥ 8**
  // v0.3.2-pre-beta M1 修复：sandbox 配合的 frontend jsPsych 是 8.2.3，jsPsych 7
  // 用 `jsPsych.init()` API 而非 8 的 `initJsPsych()`，会直接报错。
  // inline UMD 路径不强制版本校验（inlined 字符串经前端 vite 插件生成，理论上一定是 8.x）
  const externalSrcMatch = programHtml.match(
    /<script\b[^>]*\bsrc\s*=\s*["']([^"']*jspsych[^"']*?)["']/i,
  )
  let jsPsychLibOk = false
  if (externalSrcMatch && externalSrcMatch[1]) {
    // 抓主版本号：jspsych@<major>.<minor>.<patch> 或 jspsych@<major> 简写
    const verMatch = externalSrcMatch[1].match(/jspsych@(\d+)(?:\.\d+\.\d+)?/i)
    if (verMatch) {
      const major = Number(verMatch[1])
      jsPsychLibOk = major >= 8
      if (!jsPsychLibOk) {
        return fail(
          'jspsych_version_too_low',
          `jspsych major version must be >= 8 (sandbox 配合 frontend jsPsych 8.2.3); got jspsych@${major} in <script src=...>`,
        )
      }
    } else {
      // 没写版本号 → 拒（避免 jsPsych 7 旧版默认被拉）
      return fail(
        'jspsych_version_unspecified',
        'jspsych <script src=...> must pin a major version >= 8 (e.g. jspsych@8.2.3); unpinned version not allowed',
      )
    }
  } else if (
    // 内联 UMD 路径：jsPsychModule = {...} 或 window.initJsPsych 写法
    /jsPsychModule\s*=/.test(programHtml) ||
    /window\.initJsPsych\b/.test(programHtml)
  ) {
    jsPsychLibOk = true
  }
  if (!jsPsychLibOk) {
    return fail(
      'no_jspsych_lib',
      'program_html does not reference jsPsych library (no <script src=...jspsych@>=8> and no inlined jsPsych UMD)',
    )
  }

  return { ok: true }
}

function fail(reason: string, details: string): ValidationFail {
  return { ok: false, reason, details }
}