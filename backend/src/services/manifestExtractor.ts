/**
 * Hermes text output parser.
 *
 * Contract (from backend-chat task):
 *   ===PROGRAM===
 *   <JS code>
 *   ===END===
 *   ===MANIFEST===
 *   { "materials_used": [...], "entry_point": "main", "estimated_duration_sec": 120 }
 *   ===END===
 *
 * Hermes real output may have dialogue/explanation text outside the markers
 * (skill hints, comments). Here we only extract the two blocks we want, and pass the rest
 * as "explanation" to the frontend.
 *
 * Parsing strategy: strict regex multi-line block ([\s\S]*? non-greedy + DOTALL equivalent),
 * order: program first then manifest, on any miss return null (no throw).
 *
 * Security: extracted program_js is further validated by programValidator.ts.
 * Any "looks like marker" user input will not be mis-executed (manifestExtractor
 * only trusts hermes assistant message content; user messages do not call this function).
 */

export interface ManifestJson {
  materials_used: string[]
  entry_point: string
  estimated_duration_sec: number
}

export interface ExtractedProgram {
  program_js: string
  manifest: ManifestJson
  /** Plain text outside markers (explanation, follow-up questions, error notes); may be empty */
  explanation: string
}

const PROGRAM_OPEN = '===PROGRAM==='
const PROGRAM_CLOSE = '===END==='
const MANIFEST_OPEN = '===MANIFEST==='

/**
 * Extract program + manifest from hermes output.
 * @param raw  hermes assistant message content
 * @returns    {program_js, manifest, explanation} on success; null if any block is missing
 */
export function extractProgram(raw: string): ExtractedProgram | null {
  if (typeof raw !== 'string' || raw.length === 0) return null

  const programMatch = matchBlock(raw, PROGRAM_OPEN, PROGRAM_CLOSE)
  if (!programMatch) return null

  const manifestMatch = matchBlock(raw, MANIFEST_OPEN, PROGRAM_CLOSE)
  if (!manifestMatch) return null

  // manifest must be valid JSON
  let manifest: ManifestJson
  try {
    const parsed: unknown = JSON.parse(manifestMatch)
    if (!isManifestJson(parsed)) {
      return null
    }
    manifest = parsed
  } catch {
    return null
  }

  // After stripping the two blocks, the remaining text is "explanation"
  const explanation = stripBlocks(raw, [
    [PROGRAM_OPEN, PROGRAM_CLOSE],
    [MANIFEST_OPEN, PROGRAM_CLOSE],
  ]).trim()

  return {
    program_js: programMatch,
    manifest,
    explanation,
  }
}

/**
 * Extract a single block — find the first `open` marker in raw, then the next `close` marker (inclusive).
 * Use [\s\S]*? non-greedy to avoid eating the next ===END===.
 */
function matchBlock(raw: string, openMarker: string, closeMarker: string): string | null {
  const startIdx = raw.indexOf(openMarker)
  if (startIdx === -1) return null

  const afterOpen = startIdx + openMarker.length
  const closeIdx = raw.indexOf(closeMarker, afterOpen)
  if (closeIdx === -1) return null

  // Skip the newline after open (if any)
  let bodyStart = afterOpen
  if (raw[bodyStart] === '\n') bodyStart += 1
  else if (raw[bodyStart] === '\r' && raw[bodyStart + 1] === '\n') bodyStart += 2

  return raw.slice(bodyStart, closeIdx)
}

/**
 * Strip the given (open, close) blocks from raw; return remaining text.
 */
function stripBlocks(
  raw: string,
  blocks: ReadonlyArray<readonly [string, string]>,
): string {
  let result = raw
  for (const [open, close] of blocks) {
    const startIdx = result.indexOf(open)
    if (startIdx === -1) continue
    const afterOpen = startIdx + open.length
    const closeIdx = result.indexOf(close, afterOpen)
    if (closeIdx === -1) continue
    // Cut out everything from startIdx through closeIdx+close.length
    const endIdx = closeIdx + close.length
    result = result.slice(0, startIdx) + result.slice(endIdx)
  }
  return result
}

/**
 * Strict manifest shape validation.
 * - materials_used: string[]
 * - entry_point: non-empty string
 * - estimated_duration_sec: number > 0
 *
 * Extra fields do not fail (hermes can extend freely).
 */
function isManifestJson(v: unknown): v is ManifestJson {
  if (typeof v !== 'object' || v === null) return false
  const obj = v as Record<string, unknown>

  if (!Array.isArray(obj.materials_used)) return false
  if (!obj.materials_used.every((s) => typeof s === 'string')) return false

  if (typeof obj.entry_point !== 'string' || obj.entry_point.length === 0) return false

  if (typeof obj.estimated_duration_sec !== 'number') return false
  if (!Number.isFinite(obj.estimated_duration_sec)) return false
  if (obj.estimated_duration_sec <= 0) return false

  return true
}
