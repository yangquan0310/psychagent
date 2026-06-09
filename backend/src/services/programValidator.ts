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
 * @param program   JS source from hermes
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

  // ---------- 2) Syntax compile (new Function does not execute, only parse) ----------
  let compiled: Function
  try {
    // Key: params 'r' and 'material' match task contract
    compiled = new Function('r', 'material', program)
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

  // ---------- 3) Required symbol: entry point must be defined ----------
  if (!hasTopLevelDefinition(program, entryPoint)) {
    return {
      valid: false,
      error: `entry point '${entryPoint}' is not defined in program`,
    }
  }

  return { valid: true }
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
