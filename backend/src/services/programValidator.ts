/**
 * program.js syntax + shape validator.
 *
 * Contract (from backend-chat task):
 *   "Use new Function('r','material',program) to validate syntax"
 *
 * Approach:
 * 1. Compile program with new Function — SyntaxError means syntax error
 * 2. After syntax OK, validate:
 *    - Must export main entry point (manifest.entry_point)
 *    - Should not have explicit return top-level statement (program should be declarations + register main, side-effect assignment)
 *    - String length cap (in case LLM runs wild)
 *
 * Does not actually execute program (no DOM, no jsPsych context), only validates compile + required symbols.
 *
 * Security: user input is not processed here (user content does not call this; only hermes output program_js strings).
 * Even so, new Function only compiles the string into a function body — does not execute on call. We only call the
 * Function constructor and return immediately.
 *
 * v0.3.1+ 兼容 HTML 文档：hermes 在 prompt 没强制时倾向于输出"完整 HTML 文档"
 * （<!DOCTYPE html> + <script src="jspsych">），而不是纯 JS 脚本。这种情况下：
 *   - new Function 编译整段 HTML 会炸（`<!DOCTYPE` 是非法 JS）
 *   - 我们先剥 HTML 文档结构，提取所有 <script> 标签内的 JS 内容（拼接）作为
 *     compile 输入；前端 sandbox 仍然收到原始 HTML 文档（05e07a4 已能渲染）
 *   - 这样 validator 跟 frontend sandbox 各自走自己合适的代码路径
 */

export interface ValidationResult {
  valid: boolean
  /** Error message on failure; undefined on success */
  error?: string
  /** Error position (line:col), parsed from SyntaxError.stack (unreliable); we match against the message here */
  errorLine?: number
}

const MAX_PROGRAM_BYTES = 200_000 // 200KB — a complete jsPsych program shouldn't exceed this
const ENTRY_POINT_DEFAULT = 'main'

/**
 * Validate a program.js string.
 * @param program   JS source or HTML document from hermes
 * @param entryPoint  manifest.entry_point — defaults to 'main'
 */
export function validateProgram(
  program: string,
  entryPoint: string = ENTRY_POINT_DEFAULT,
): ValidationResult {
  // ---------- 1) Basic shape ----------
  if (typeof program !== 'string') {
    return { valid: false, error: 'program is not a string' }
  }
  if (program.length === 0) {
    return { valid: false, error: 'program is empty' }
  }
  if (program.length > MAX_PROGRAM_BYTES) {
    return {
      valid: false,
      error: `program too large: ${program.length} > ${MAX_PROGRAM_BYTES} bytes`,
    }
  }

  // ---------- 2) v0.3.1+ 兼容 HTML 文档 ----------
  //   检测 program 是否是 HTML 文档：
  //     - trimStart 后以 '<' 开头
  //     - 含 <!DOCTYPE 或 <html 标记
  //   是 HTML：剥 <script> 段出来作为 compile 输入（前端 sandbox 仍然拿 HTML
  //   走 05e07a4 那条 HTML 渲染路径）
  const isHtml = isHtmlDocument(program)
  const compileSource = isHtml ? extractAllScriptBodies(program) : program

  if (isHtml && compileSource.trim().length === 0) {
    return {
      valid: false,
      error: 'HTML program has no <script> body to validate',
    }
  }

  // ---------- 3) Syntax compile (new Function does not execute, only parse) ----------
  let compiled: Function
  try {
    // Key: params 'r' and 'material' match task contract
    compiled = new Function('r', 'material', compileSource)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      valid: false,
      error: `syntax error: ${truncate(msg, 500)}`,
      errorLine: extractLineNumber(msg),
    }
  }

  // new Function won't throw on common non-syntax issues (undefined variable references are runtime);
  // we do light shape checks only, not actual invocation
  void compiled

  // ---------- 4) Required symbol: entry point must be defined ----------
  //   HTML 路径下检查剥出来的 <script> 内容；
  //   纯 JS 路径检查 program 整体。
  if (!hasTopLevelDefinition(compileSource, entryPoint)) {
    return {
      valid: false,
      error: `entry point '${entryPoint}' is not defined in program`,
    }
  }

  return { valid: true }
}

/**
 * v0.3.1+：判断 program 是不是 HTML 文档
 *   - trim 后以 '<' 开头
 *   - 含 <!DOCTYPE 或 <html
 *
 * 用途：区分 hermes 的"纯 JS 脚本"输出和"完整 HTML 文档"输出
 */
function isHtmlDocument(program: string): boolean {
  const trimmed = program.trimStart()
  if (trimmed.length === 0) return false
  if (trimmed.startsWith('<')) {
    // 进一步确认是 HTML（不是某些模板字面量模板）
    //   <!DOCTYPE / <html / <script / <body / <head 都视为 HTML
    if (/^<!doctype\s+html/i.test(trimmed)) return true
    if (/^<html[\s>]/i.test(trimmed)) return true
    if (/^<script[\s>]/i.test(trimmed)) return true
    if (/^<body[\s>]/i.test(trimmed)) return true
    if (/^<head[\s>]/i.test(trimmed)) return true
  }
  return false
}

/**
 * v0.3.1+：从 HTML 文档中提取所有 <script> 标签的 body 内容（拼接）
 *   - 跳过 <script src="...">（外部脚本，validator 不管）
 *   - 保留 <script>...</script> 的内部 body
 *   - 各 script body 之间用 \n\n 分隔
 *
 * 注：只处理**内联** script body（new Function 编译不识别 src= 外部资源）。
 * 外部脚本是 jsPsych 之类的前端库，validator 不需要也不该处理。
 */
function extractAllScriptBodies(html: string): string {
  const bodies: string[] = []
  // 简单 regex 扫描：非贪婪匹配
  //   - 匹配 <script ...>...</script>
  //   - 如果 script 标签有 src= 属性，整个 script 跳过
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1] ?? ''
    const body = m[2] ?? ''
    // 跳过外部脚本（带 src=）
    if (/\bsrc\s*=/i.test(attrs)) continue
    bodies.push(body)
  }
  return bodies.join('\n\n')
}

/**
 * Look for a top-level definition of identifier `entryPoint` in the source.
 *
 * Supported:
 *   - `function NAME(`
 *   - `const NAME =`
 *   - `let NAME =`
 *   - `var NAME =`
 *   - `window.NAME =` / `globalThis.NAME =` / `self.NAME =`
 *   - `class NAME`  (class declarations count)
 *   - `export function NAME` / `export const NAME`
 *
 * Case-insensitive in spirit, but matches are exact identifier. \s* allows newlines.
 */
function hasTopLevelDefinition(source: string, name: string): boolean {
  // Escape regex special chars (identifiers are usually safe, but just in case)
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  const patterns: RegExp[] = [
    // function/class declarations
    new RegExp(`(?:^|\\n|;)\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${escaped}\\b`),
    new RegExp(`(?:^|\\n|;)\\s*(?:export\\s+)?class\\s+${escaped}\\b`),
    // variable declarations
    new RegExp(`(?:^|\\n|;)\\s*(?:export\\s+)?(?:const|let|var)\\s+${escaped}\\b`),
    // global object assignment
    new RegExp(`\\b(?:window|globalThis|self)\\s*\\.\\s*${escaped}\\s*=`),
  ]

  return patterns.some((re) => re.test(source))
}

/**
 * Extract "line X" position info from SyntaxError message.
 * V8: "Unexpected token (1:23)" -> 1
 * SpiderMonkey: "expected expression, got 'X' at line 1 column 23 of eval" -> 1
 */
function extractLineNumber(msg: string): number | undefined {
  // V8 format: file.js:1:23
  let m = /\b(\d+):\d+\b/.exec(msg)
  if (m) return Number(m[1])

  // SpiderMonkey format: line 1
  m = /\bline\s+(\d+)\b/i.exec(msg)
  if (m) return Number(m[1])

  return undefined
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}…`
}
